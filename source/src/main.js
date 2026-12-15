import './styles.css';
import { extractServiceNote, toMarkdown, toPlainText, collapseRepeats } from './formatter.js';
import { decodeAudioFile, unlockAudio } from './audio.js';
import { detectIOS } from './platform.js';

const $ = (id) => document.getElementById(id);
const LS_SETTINGS = 'caldwell.settings.v1';
const LS_NOTES = 'caldwell.notes.v1';
const BASE = new URL('./', location.href).href;

// ---------- State ----------
let worker = null;
let busy = false;
let current = null; // { fields, meta }
let lastSource = { language: null, translated: false };
const DEFAULT_MODEL = 'onnx-community/whisper-small#q4-q8'; // ~1.5 GB renderer RAM: below what Android Chrome tolerated for Base
const LIGHT_MODEL = 'onnx-community/whisper-base#q4-q8'; // ~0.9 GB
// iPhone/iPad (Safari and the home-screen app) have a tighter memory limit than Android Chrome, and Safari gives no memory reading.
// Start iOS on the Light model; "Small, phone-safe" stays selectable in Settings.
const IOS = detectIOS();
const PLATFORM_DEFAULT = IOS ? LIGHT_MODEL : DEFAULT_MODEL;
const settings = Object.assign({ model: PLATFORM_DEFAULT, mode: 'auto', engine: 'auto' }, JSON.parse(localStorage.getItem(LS_SETTINGS) || '{}'));
// v3 (Dec 2026): the full-precision Small (and the older Base) used 1.8-2.4 GB of RAM and crashed Android Chrome ("Aw, Snap!").
// Move everyone who was auto-bumped to those onto the phone-safe default, once. Users can still pick Small HQ afterwards.
let startupNotice = '';
if (!settings.v3) {
  if (settings.model === 'onnx-community/whisper-small' || settings.model === 'onnx-community/whisper-base') settings.model = DEFAULT_MODEL;
  if (settings.engine === 'webgpu') settings.engine = 'auto';
  settings.v2 = 1; settings.v3 = 1;
  localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
}
// iOS one-time move (Dec 2026): iPhones/iPads that already have a Small model saved are moved to Light, unless the user picked the model themselves.
// Runs after the v3 migration so an old full-precision Small ends up on Light too. A later manual choice is remembered (modelManual) and kept.
if (IOS && !settings.ios1) {
  if (!settings.modelManual && (settings.model === DEFAULT_MODEL || settings.model === 'onnx-community/whisper-small')) settings.model = LIGHT_MODEL;
  settings.ios1 = 1;
  localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
}
// Crash recovery: if the last transcription never finished (the tab was killed for low memory), step down to a lighter model.
const LS_INFLIGHT = 'caldwell.inflight';
const wasInflight = localStorage.getItem(LS_INFLIGHT);
if (wasInflight) {
  localStorage.removeItem(LS_INFLIGHT);
  const next = wasInflight === DEFAULT_MODEL || wasInflight === 'onnx-community/whisper-small' ? LIGHT_MODEL : wasInflight === LIGHT_MODEL ? 'onnx-community/whisper-tiny' : null;
  if (next && settings.model === wasInflight) {
    settings.model = next; settings.engine = settings.engine === 'webgpu' ? 'auto' : settings.engine;
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
    startupNotice = 'The last transcription ran out of memory and the tab was closed by the phone. Caldwell switched to the lighter "' + (next === LIGHT_MODEL ? 'Light' : 'Tiny') + '" model. You can change this in Transcription settings.';
  }
}
const markInflight = () => localStorage.setItem(LS_INFLIGHT, settings.model);
const clearInflight = () => localStorage.removeItem(LS_INFLIGHT);
// A normal close/refresh is not a crash. iOS Safari also fires pagehide when it discards or reloads a tab it killed for memory,
// so on iOS the flag is kept and the next launch steps down (a manual refresh mid-transcription steps down too, which is harmless).
if (!IOS) window.addEventListener('pagehide', clearInflight);

function todayISO(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate());
}
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.add('hidden'), 1800);
}
function isQuotaError(e) {
  const name = (e && e.name) || '';
  const msg = String((e && e.message) || e || '');
  return name === 'QuotaExceededError' || /quota|storage is full|not enough storage/i.test(msg);
}
function friendlyError(e) {
  if (isQuotaError(e)) return 'This phone is out of storage space for the Whisper model. Free up space (or tap "Clear cached models" in Transcription settings), then try again. The note can still be made by pasting a transcript.';
  return (e && e.message) || String(e);
}
function showError(msg) { $('error-text').textContent = msg; $('error-card').classList.toggle('hidden', !msg); }
function setStatus(text, { pct = null, meta = null, done = false } = {}) {
  $('status-card').classList.remove('hidden');
  $('status-text').textContent = text;
  if (pct != null) $('bar').style.width = Math.max(0, Math.min(100, pct)) + '%';
  if (meta != null) $('status-meta').textContent = meta;
  $('spinner').classList.toggle('stopped', done);
}
function fmtMB(b) { return (b / 1048576).toFixed(b > 104857600 ? 0 : 1) + ' MB'; }

// ---------- Tabs ----------
document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('active', x === b));
  document.querySelectorAll('.panel').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== b.dataset.tab));
}));

// ---------- Settings ----------
for (const k of ['model', 'mode', 'engine']) {
  $(k).value = settings[k];
  $(k).addEventListener('change', () => { settings[k] = $(k).value; if (k === 'model') settings.modelManual = 1; localStorage.setItem(LS_SETTINGS, JSON.stringify(settings)); refreshModelPill(); });
}
$('call-date').value = todayISO();
if (IOS) {
  const smallOpt = $('model').querySelector('option[value="onnx-community/whisper-small#q4-q8"]');
  if (smallOpt) smallOpt.textContent = 'Small, phone-safe: most accurate, ~215 MB, ~1.5 GB RAM (may crash on older iPhones)';
  const lightOpt = $('model').querySelector('option[value="onnx-community/whisper-base#q4-q8"]');
  if (lightOpt) lightOpt.textContent = 'Light: fastest, ~75 MB, ~0.9 GB RAM (recommended on iPhone; misses more names & numbers)';
}
// Safari starts audio suspended until a tap; unlock it on the first user gesture so decoding recordings works.
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, () => unlockAudio(), { passive: true, capture: true });

// ---------- Worker ----------
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
  worker.addEventListener('message', onWorkerMessage);
  worker.addEventListener('error', (e) => { clearInflight(); finishBusy(); showError('Transcriber crashed: ' + (e.message || 'unknown error') + '. Try the CPU engine or a smaller model.'); });
  return worker;
}
let pending = null;
function onWorkerMessage(ev) {
  const m = ev.data;
  if (m.type === 'progress') {
    if (m.total) setStatus('Downloading model (one time)…', { pct: (m.loaded / m.total) * 100, meta: fmtMB(m.loaded) + ' of ' + fmtMB(m.total) + ' · ' + (m.file || '') });
  } else if (m.type === 'status') {
    setStatus(m.text);
  } else if (m.type === 'ready') {
    $('pill-engine').textContent = 'Engine: ' + (m.device === 'webgpu' ? 'WebGPU' : 'CPU (WASM)') + (self.crossOriginIsolated ? ' · multi-thread' : '');
    $('pill-engine').className = 'pill ok';
    refreshModelPill();
    if (pending && pending.type === 'load') { setStatus('Model ready (cached for offline use)', { pct: 100, done: true, meta: '' }); finishBusy(); pending.resolve(); pending = null; }
  } else if (m.type === 'language') {
    lastSource.language = m;
    $('status-meta').textContent = 'Detected language: ' + m.name + (m.prob ? ' (' + Math.round(m.prob * 100) + '%)' : '');
  } else if (m.type === 'partial') {
    $('partial').textContent = m.text;
  } else if (m.type === 'result') {
    if (pending && pending.type === 'transcribe') { pending.resolve(m); pending = null; }
  } else if (m.type === 'error') {
    if (pending) { pending.reject(new Error(m.message)); pending = null; }
  }
}
function callWorker(type, payload, transfer = []) {
  return new Promise((resolve, reject) => {
    markInflight();
    const done = (fn) => (v) => { clearInflight(); fn(v); };
    pending = { type, resolve: done(resolve), reject: done(reject) };
    getWorker().postMessage({ type, model: settings.model, engine: settings.engine, mode: settings.mode, threads: settings.threads || 0, sess: settings.sess || null, ortBase: BASE + 'ort/', ...payload }, transfer);
  });
}
function startBusy() { busy = true; showError(''); document.querySelectorAll('#paste-go,#preload,#rec-start').forEach((b) => (b.disabled = true)); }
function finishBusy() { busy = false; document.querySelectorAll('#paste-go,#preload,#rec-start').forEach((b) => (b.disabled = false)); }

$('preload').addEventListener('click', async () => {
  if (busy) return;
  startBusy(); setStatus('Preparing model…', { pct: 0 });
  try { await callWorker('load', {}); } catch (e) { finishBusy(); showError('Model load failed: ' + friendlyError(e)); }
});

$('clear-models').addEventListener('click', async () => {
  if (busy) return;
  if (!confirm('Delete the downloaded Whisper models from this phone? The app keeps working, but the next transcription will download a model again (Wi-Fi recommended).')) return;
  try {
    let freed = 0;
    if ('caches' in self) {
      const c = await caches.open('transformers-cache');
      for (const k of await c.keys()) { const r = await c.match(k); const n = Number(r && r.headers.get('content-length')) || 0; freed += n; await c.delete(k); }
    }
    if (worker) { worker.terminate(); worker = null; pending = null; }
    toast('Cleared cached models' + (freed ? ' (' + fmtMB(freed) + ')' : ''));
  } catch (e) { showError('Could not clear cached models: ' + (e.message || e)); }
  refreshModelPill();
});
if (startupNotice) showError(startupNotice);

// ---------- Pipeline ----------
async function processAudio(fileOrBlob, label) {
  if (busy) return;
  startBusy();
  $('partial').textContent = '';
  lastSource = { language: null, translated: false };
  try {
    setStatus('Decoding audio…', { pct: 2, meta: label || '' });
    const { samples, duration } = await decodeAudioFile(fileOrBlob);
    if (duration < 0.3) throw new Error('That recording is too short (' + duration.toFixed(1) + ' s) to contain speech.');
    setStatus('Audio ready: ' + duration.toFixed(1) + ' s. Loading Whisper…', { pct: 5 });
    const res = await callWorker('transcribe', { audio: samples }, [samples.buffer]);
    const secs = res.seconds.toFixed(1);
    setStatus('Done in ' + secs + ' s', { pct: 100, done: true, meta: (res.translated ? 'Translated from ' + res.language.name + ' → English' : 'Language: ' + (res.language && res.language.name || 'English')) + ' · ' + (res.device === 'webgpu' ? 'WebGPU' : 'CPU') + ' · ' + settings.model.split('/').pop() });
    lastSource = { language: res.language && res.language.name, translated: res.translated };
    buildNote(collapseRepeats(res.text || ''), { source: label, audioSeconds: duration, language: res.language && res.language.name, translated: res.translated, model: settings.model.split('/').pop(), device: res.device });
  } catch (e) {
    showError(friendlyError(e));
    setStatus('Stopped', { done: true });
  } finally {
    finishBusy();
    refreshModelPill();
  }
}

function buildNote(transcript, meta = {}) {
  const fields = extractServiceNote(transcript, {
    providedPhone: $('provided-phone').value,
    callDate: $('call-date').value || null,
    detectedLanguage: meta.language,
    translated: meta.translated,
  });
  current = { fields, meta: { ...meta, createdAt: new Date().toISOString(), callDate: $('call-date').value } };
  fillForm(fields);
  $('result-card').classList.remove('hidden');
  autosize();
  $('result-meta').textContent = [meta.source, meta.language && (meta.translated ? 'translated from ' + meta.language : meta.language)].filter(Boolean).join(' · ');
  renderMarkdown();
  $('result-card').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- Editable form ----------
const FIELD_IDS = { business: 'f-business', primaryContact: 'f-primary', number: 'f-number', issue: 'f-issue', timing: 'f-timing', notes: 'f-notes', transcript: 'f-transcript' };
function fillForm(f) {
  for (const [k, id] of Object.entries(FIELD_IDS)) $(id).value = f[k] || '';
  renderContacts(f.additionalContacts || []);
  autosize();
}
function readForm() {
  const f = {};
  for (const [k, id] of Object.entries(FIELD_IDS)) f[k] = $(id).value.trim();
  f.additionalContacts = [...document.querySelectorAll('.contact-row')].map((r) => ({ name: r.querySelector('.c-name').value.trim(), number: r.querySelector('.c-num').value.trim() })).filter((c) => c.name);
  return f;
}
function renderContacts(list) {
  const box = $('contacts'); box.innerHTML = '';
  for (const c of list) addContactRow(c);
}
function addContactRow(c = { name: '', number: '' }) {
  const row = document.createElement('div'); row.className = 'contact-row';
  row.innerHTML = '<input class="c-name" placeholder="Name" /><input class="c-num" placeholder="Number" inputmode="tel" /><button class="btn tiny c-del" title="Remove">✕</button>';
  row.querySelector('.c-name').value = c.name || ''; row.querySelector('.c-num').value = c.number || '';
  row.querySelector('.c-del').addEventListener('click', () => { row.remove(); renderMarkdown(); });
  row.addEventListener('input', renderMarkdown);
  $('contacts').appendChild(row);
}
$('add-contact').addEventListener('click', () => { addContactRow(); renderMarkdown(); });
for (const id of Object.values(FIELD_IDS)) $(id).addEventListener('input', () => { renderMarkdown(); });
function autosize() { document.querySelectorAll('#result-card textarea').forEach((t) => { t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 4, 420) + 'px'; }); }
function renderMarkdown() { if (!current) return; current.fields = readForm(); $('md').textContent = toMarkdown(current.fields); }

$('reextract').addEventListener('click', () => buildNote($('f-transcript').value, current ? current.meta : {}));
$('paste-go').addEventListener('click', () => {
  const t = $('paste-text').value.trim();
  if (!t) { showError('Paste a transcript first.'); return; }
  showError('');
  buildNote(t, { source: 'Pasted transcript' });
});

// ---------- Copy / share / save ----------
async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); toast(label + ' copied'); }
  catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast(label + ' copied'); } catch { toast('Copy failed'); } ta.remove();
  }
}
$('copy-md').addEventListener('click', () => { renderMarkdown(); copyText(toMarkdown(current.fields), 'Markdown'); });
$('copy-txt').addEventListener('click', () => { renderMarkdown(); copyText(toPlainText(current.fields), 'Plain text'); });
$('share').addEventListener('click', async () => {
  renderMarkdown();
  const text = toPlainText(current.fields);
  if (navigator.share) { try { await navigator.share({ title: 'Service note: ' + current.fields.business, text }); } catch {} }
  else copyText(text, 'Note (share not supported)');
});
function loadNotes() { try { return JSON.parse(localStorage.getItem(LS_NOTES) || '[]'); } catch { return []; } }
function saveNotes(list) { localStorage.setItem(LS_NOTES, JSON.stringify(list)); }
$('save').addEventListener('click', () => {
  renderMarkdown();
  const list = loadNotes();
  const id = current.meta.id || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
  current.meta.id = id;
  const entry = { id, savedAt: new Date().toISOString(), fields: current.fields, meta: current.meta };
  const i = list.findIndex((x) => x.id === id);
  if (i >= 0) list[i] = entry; else list.unshift(entry);
  saveNotes(list.slice(0, 200));
  renderSaved(); toast('Saved on this phone');
});
function renderSaved() {
  const list = loadNotes();
  $('saved-count').textContent = list.length ? list.length + ' saved' : '';
  const ul = $('saved'); ul.innerHTML = '';
  if (!list.length) { ul.innerHTML = '<li class="meta">No saved notes yet. Notes are stored only on this device.</li>'; return; }
  for (const n of list) {
    const li = document.createElement('li');
    const when = new Date(n.savedAt);
    const title = (n.fields.business && n.fields.business !== 'Not stated' ? n.fields.business : n.fields.primaryContact) || 'Note';
    li.innerHTML = '<div class="s-title"></div><div class="meta"></div><div class="s-actions"><button class="btn tiny s-view">Open</button><button class="btn tiny s-copy">Copy</button><button class="btn tiny s-del">Delete</button></div>';
    li.querySelector('.s-title').textContent = title + (n.fields.primaryContact && n.fields.primaryContact !== 'Not stated' && title !== n.fields.primaryContact ? ' · ' + n.fields.primaryContact : '');
    li.querySelector('.meta').textContent = when.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) + ' · ' + (n.fields.issue || '').slice(0, 80);
    li.querySelector('.s-view').addEventListener('click', () => {
      current = { fields: n.fields, meta: n.meta || { id: n.id } }; current.meta.id = n.id;
      fillForm(n.fields); $('result-card').classList.remove('hidden'); autosize(); renderMarkdown();
      $('result-meta').textContent = 'Saved ' + when.toLocaleDateString();
      $('result-card').scrollIntoView({ behavior: 'smooth' });
    });
    li.querySelector('.s-copy').addEventListener('click', () => copyText(toMarkdown(n.fields), 'Markdown'));
    li.querySelector('.s-del').addEventListener('click', () => { if (confirm('Delete this saved note?')) { saveNotes(loadNotes().filter((x) => x.id !== n.id)); renderSaved(); } });
    ul.appendChild(li);
  }
}
renderSaved();

// ---------- Upload ----------
const drop = $('drop');
$('file').addEventListener('change', () => { const f = $('file').files[0]; if (f) handleFile(f); $('file').value = ''; });
['dragenter', 'dragover'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((e) => drop.addEventListener(e, (ev) => { ev.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (ev) => { const f = ev.dataTransfer.files[0]; if (f) handleFile(f); });
// The picker accepts any file (so phones show their file manager), so reject obvious non-audio picks up front.
const NON_AUDIO_EXT = /\.(jpe?g|png|gif|webp|heic|heif|bmp|svg|pdf|docx?|xlsx?|pptx?|txt|rtf|csv|zip|rar|7z|apk|json|html?|vcf|ics)$/i;
function nonAudioReason(f) {
  const type = (f.type || '').toLowerCase();
  if (/^(image|text)\//.test(type) || /^application\/(pdf|zip|json|msword|vnd\.)/.test(type)) return type;
  if (!type.startsWith('audio/') && !type.startsWith('video/') && NON_AUDIO_EXT.test(f.name || '')) return 'file type';
  return '';
}
function handleFile(f) {
  const bad = nonAudioReason(f);
  if (bad) {
    $('filename').textContent = f.name + ' · ' + fmtMB(f.size);
    showError('"' + f.name + '" doesn\'t look like an audio recording (' + bad + '). Pick a call recording such as .m4a, .mp3, .wav, .ogg, .aac, .amr or .3gp, or paste the transcript instead.');
    return;
  }
  $('filename').textContent = f.name + ' · ' + fmtMB(f.size);
  if (f.lastModified) $('call-date').value = todayISO(new Date(f.lastModified));
  processAudio(f, f.name);
}

// ---------- Record ----------
let rec = null, recChunks = [], recStart = 0, recTimer = null, recStream = null, recCancelled = false;
function recUI(on) {
  $('rec-start').classList.toggle('hidden', on); $('rec-stop').classList.toggle('hidden', !on); $('rec-cancel').classList.toggle('hidden', !on);
  document.querySelector('[data-panel="record"]').classList.toggle('recording', on);
}
$('rec-start').addEventListener('click', async () => {
  if (busy) return;
  showError('');
  if (!navigator.mediaDevices || !window.MediaRecorder) { showError('Recording needs HTTPS (or localhost) and a browser with MediaRecorder.'); return; }
  try { recStream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { showError('Microphone permission denied or unavailable: ' + e.message); return; }
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  rec = new MediaRecorder(recStream, mime ? { mimeType: mime } : undefined);
  recChunks = []; recCancelled = false;
  rec.ondataavailable = (e) => { if (e.data && e.data.size) recChunks.push(e.data); };
  rec.onstop = () => {
    recStream.getTracks().forEach((t) => t.stop()); clearInterval(recTimer); recUI(false);
    if (recCancelled) { $('rec-timer').textContent = '0:00'; return; }
    const blob = new Blob(recChunks, { type: rec.mimeType || 'audio/webm' });
    $('call-date').value = todayISO();
    processAudio(blob, 'Recording ' + $('rec-timer').textContent);
  };
  rec.start(1000); recStart = Date.now(); recUI(true);
  recTimer = setInterval(() => { const s = Math.floor((Date.now() - recStart) / 1000); $('rec-timer').textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }, 250);
});
$('rec-stop').addEventListener('click', () => { if (rec && rec.state !== 'inactive') rec.stop(); });
$('rec-cancel').addEventListener('click', () => { recCancelled = true; if (rec && rec.state !== 'inactive') rec.stop(); });

// ---------- Status pills ----------
async function refreshModelPill() {
  const pill = $('pill-model');
  try {
    if (!('caches' in self)) { pill.textContent = 'Model: no cache'; return; }
    const c = await caches.open('transformers-cache');
    const keys = await c.keys();
    const id = settings.model.split('#')[0];
    const hits = keys.filter((k) => k.url.includes(id + '/'));
    const hasOnnx = hits.some((k) => /\/onnx\//.test(k.url));
    pill.textContent = 'Model: ' + ({ 'onnx-community/whisper-small#q4-q8': 'Small (phone-safe)', 'onnx-community/whisper-base#q4-q8': 'Light', 'onnx-community/whisper-tiny': 'Tiny', 'onnx-community/whisper-small': 'Small HQ' }[settings.model] || settings.model.split('/').pop()) + (hasOnnx ? ' cached ✓' : ' not downloaded');
    pill.className = 'pill ' + (hasOnnx ? 'ok' : 'warn');
  } catch { pill.textContent = 'Model: unknown'; }
}
refreshModelPill();

async function setupSW() {
  const pill = $('pill-offline');
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) { pill.textContent = 'App: online only'; pill.className = 'pill warn'; return; }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    await navigator.serviceWorker.ready;
    pill.textContent = 'App: offline ready ✓'; pill.className = 'pill ok';
    window.__swRegistered = !!reg;
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  } catch (e) { pill.textContent = 'App: offline unavailable'; pill.className = 'pill warn'; }
}
setupSW();
window.addEventListener('online', () => toast('Back online'));
window.addEventListener('offline', () => toast('Offline. Cached model still works.'));

// ---------- Android share target (My Files -> Share -> Caldwell) ----------
async function handleSharedAudio() {
  const params = new URLSearchParams(location.search);
  const flag = params.get('shared');
  if (!flag) return;
  history.replaceState(null, '', location.pathname + location.hash);
  if (flag !== '1') { showError(flag === 'none' ? 'No file came through from the share. Try sharing the recording again, or pick it with the button.' : 'Could not receive the shared file. Try picking it with the button.'); return; }
  try {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 5000))]).catch(() => {});
    const cache = await caches.open('caldwell-share-v1');
    const key = new URL('./__shared_audio__', BASE).href;
    const res = await cache.match(key);
    if (!res) { showError('The shared recording was not found. Try sharing it again, or pick it with the button.'); return; }
    await cache.delete(key);
    const blob = await res.blob();
    const name = decodeURIComponent(res.headers.get('X-File-Name') || 'shared-recording');
    const lm = Number(res.headers.get('X-Last-Modified')) || Date.now();
    const file = new File([blob], name, { type: blob.type === 'application/octet-stream' ? '' : blob.type, lastModified: lm });
    document.querySelector('.tab[data-tab="upload"]')?.click();
    handleFile(file);
  } catch (e) {
    showError('Could not open the shared recording: ' + (e && e.message ? e.message : e));
  }
}
handleSharedAudio();
