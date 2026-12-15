// Caldwell Notes — on-device Whisper worker (Transformers.js v3, WebGPU → WASM fallback)
import { pipeline, env, Tensor, WhisperTextStreamer } from '@huggingface/transformers';
import { segmentAudio, levelAudio } from './segment.js';
import { decodeSegment } from './guard.js';

env.allowLocalModels = false;
env.useBrowserCache = true; // model files persist in Cache Storage ("transformers-cache") for offline use

const LANG_NAMES = { en: 'English', es: 'Spanish', zh: 'Chinese', yue: 'Cantonese', vi: 'Vietnamese', tl: 'Tagalog', ko: 'Korean', ja: 'Japanese',
  ar: 'Arabic', fa: 'Persian', he: 'Hebrew', ur: 'Urdu', hi: 'Hindi', pa: 'Punjabi', pt: 'Portuguese', fr: 'French', de: 'German', it: 'Italian',
  ru: 'Russian', uk: 'Ukrainian', tr: 'Turkish', th: 'Thai', km: 'Khmer', lo: 'Lao', my: 'Burmese', id: 'Indonesian', ms: 'Malay', hy: 'Armenian',
  el: 'Greek', pl: 'Polish', nl: 'Dutch', ro: 'Romanian', ps: 'Pashto', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', gu: 'Gujarati', sw: 'Swahili',
  so: 'Somali', am: 'Amharic', haw: 'Hawaiian', ne: 'Nepali', sr: 'Serbian', hr: 'Croatian', bs: 'Bosnian', sq: 'Albanian', az: 'Azerbaijani',
  ka: 'Georgian', mn: 'Mongolian', kk: 'Kazakh', uz: 'Uzbek', jw: 'Javanese', su: 'Sundanese', la: 'Latin', cy: 'Welsh', ga: 'Irish' };

// Phones (Android Chrome) kill a tab that uses too much RAM ("Aw, Snap!"): keep the CPU engine, 2 threads and lighter model files there.
const IS_MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test((self.navigator && navigator.userAgent) || '')
  // iPadOS 13+ reports a desktop Mac user agent; a Mac with a touch screen is an iPad.
  || (!!self.navigator && /Mac/i.test(navigator.platform || navigator.userAgent || '') && (navigator.maxTouchPoints || 0) > 1);

// Safari has DecompressionStream from 16.4. Older iOS gets a clear message instead of a cryptic failure.
async function gunzip(buf) {
  if (typeof DecompressionStream === 'function') {
    return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  throw new Error('This browser is too old to unpack the speech engine. Update iOS / Safari (16.4 or newer) and try again.');
}

let lastThreads = 0;
let pipe = null;
let loadedKey = '';
let device = 'wasm';

function post(type, data = {}) { self.postMessage({ type, ...data }); }

async function webgpuInfo() {
  try {
    if (!self.navigator || !navigator.gpu) return null;
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) return null;
    return { f16: adapter.features.has('shader-f16') };
  } catch { return null; }
}

async function load({ model: modelKey, engine, ortBase, threads, sess }) {
  lastThreads = threads;
  const [model, variant0 = ''] = modelKey.split('#');
  const variant = variant0 || (/whisper-tiny/.test(model) ? 'q4-q8' : ''); // tiny with 4-bit encoder/8-bit decoder: ~0.8 GB RAM instead of 1.2 GB // e.g. onnx-community/whisper-small#lite
  if (ortBase) {
    env.backends.onnx.wasm.wasmPaths = ortBase; // bundled locally → works offline
    // Static hosts without COOP/COEP headers (e.g. GitHub Pages) can't use SharedArrayBuffer: stay single-threaded there.
    const wanted = Number(threads) > 0 ? Number(threads) : IS_MOBILE ? 2 : 4;
    env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(wanted, self.navigator.hardwareConcurrency || 2) : 1;
    // The ONNX runtime .wasm (21 MB) ships gzip-compressed (5 MB) so it fits static-host upload limits; unpack once per worker.
    if (!env.backends.onnx.wasm.wasmBinary) {
      const res = await fetch(ortBase + 'ort-wasm-simd-threaded.jsep.wasm.bin');
      if (!res.ok) throw new Error('Could not load ONNX runtime (' + res.status + ')');
      let buf = await res.arrayBuffer();
      const head = new Uint8Array(buf, 0, 2);
      if (head[0] === 0x1f && head[1] === 0x8b) { // still gzipped (a host that already unpacked it would send raw wasm)
        buf = await gunzip(buf);
      }
      env.backends.onnx.wasm.wasmBinary = buf;
    }
  }
  // WebGPU on a phone means big GPU buffers on top of the model in RAM: only use it there when explicitly chosen.
  const gpu = engine === 'wasm' || (IS_MOBILE && engine !== 'webgpu') ? null : await webgpuInfo();
  const want = gpu ? 'webgpu' : 'wasm';
  const key = modelKey + '|' + want;
  if (pipe && loadedKey === key) { post('ready', { device, model: modelKey }); return; }
  if (pipe) { try { await pipe.dispose(); } catch {} pipe = null; }
  const files = new Map();
  const progress_callback = (p) => {
    if (p.status === 'progress' || p.status === 'download' || p.status === 'initiate' || p.status === 'done') {
      const f = files.get(p.file) || { loaded: 0, total: 0 };
      if (p.total) f.total = p.total;
      if (p.loaded != null) f.loaded = p.loaded;
      if (p.status === 'done' && f.total) f.loaded = f.total;
      files.set(p.file, f);
      let loaded = 0, total = 0;
      for (const v of files.values()) { loaded += v.loaded; total += v.total; }
      post('progress', { file: p.file, loaded, total, status: p.status });
    }
  };
  const tryLoad = async (dev) => {
    // Tested on Carson's real calls: a quantized (q8/q4) ENCODER garbles or loops on phone audio,
    // while a full-precision encoder + 4-bit decoder is accurate and fast. Same files for CPU and WebGPU,
    // so switching engines doesn't re-download. whisper-small uses an fp16 encoder to keep the download sane.
    const small = /whisper-small/.test(model);
    // 'lite' = 4-bit encoder AND decoder (about 290 MB, far less RAM); tested accurate on Carson's calls, unlike 8-bit encoders which loop.
    const dt = /^(fp32|fp16|q8|q4)-(fp32|fp16|q8|q4)$/.exec(variant === 'lite' ? 'q4-q4' : variant);
    const dtype = dt
      ? { encoder_model: dt[1], decoder_model_merged: dt[2] }
      : { encoder_model: small && (dev === 'wasm' || (gpu && gpu.f16)) ? 'fp16' : 'fp32', decoder_model_merged: 'q4' };
    post('status', { text: 'Loading ' + model.split('/').pop() + ' on ' + (dev === 'webgpu' ? 'WebGPU' : 'CPU (WASM)') + '…' });
    return pipeline('automatic-speech-recognition', model, { device: dev, dtype, progress_callback, ...(sess ? { session_options: sess } : {}) });
  };
  try {
    pipe = await tryLoad(want);
    device = want;
  } catch (e) {
    if (want !== 'webgpu') throw e;
    post('status', { text: 'WebGPU failed (' + (e && e.message ? e.message.slice(0, 80) : e) + '), falling back to CPU…' });
    pipe = await tryLoad('wasm');
    device = 'wasm';
  }
  loadedKey = modelKey + '|' + device;
  post('ready', { device, model: modelKey });
}

async function detectLanguage(audio) {
  const { processor, model, tokenizer } = pipe;
  const inputs = await processor(audio.subarray(0, Math.min(audio.length, 30 * 16000)));
  const sot = tokenizer.model.tokens_to_ids.get('<|startoftranscript|>');
  const decoder_input_ids = new Tensor('int64', BigInt64Array.from([BigInt(sot)]), [1, 1]);
  const out = await model({ ...inputs, decoder_input_ids });
  const logits = out.logits.data;
  const V = out.logits.dims.at(-1);
  const base = logits.length - V;
  let best = null, bestScore = -Infinity;
  const scores = [];
  for (const [tok, id] of tokenizer.model.tokens_to_ids) {
    const m = /^<\|([a-z]{2,3})\|>$/.exec(tok);
    if (!m) continue;
    const s = logits[base + id];
    scores.push(s);
    if (s > bestScore) { bestScore = s; best = m[1]; }
  }
  const max = Math.max(...scores);
  const sum = scores.reduce((a, s) => a + Math.exp(s - max), 0);
  const prob = Math.exp(bestScore - max) / sum;
  return { code: best, name: LANG_NAMES[best] || best, prob };
}

async function runPipe(audio, opts) {
  try {
    return await pipe(audio, opts);
  } catch (e) {
    if (device !== 'webgpu') throw e;
    post('status', { text: 'WebGPU run failed, retrying on CPU…' });
    await load({ model: loadedKey.split('|')[0], engine: 'wasm', threads: lastThreads });
    const { streamer, ...rest } = opts;
    return await pipe(audio, rest);
  }
}

async function transcribe({ audio, mode }) {
  audio = audio instanceof Float32Array ? audio : new Float32Array(audio);
  const t0 = performance.now();
  const durationS = audio.length / 16000;
  // Phone recordings are often quiet or carry a DC offset: level them, then cut at natural pauses into ≤28 s
  // pieces so every word is decoded exactly once (no 30 s seam merging, which dropped/duplicated sentences).
  const leveled = levelAudio(audio);
  const segs = segmentAudio(leveled);
  let lang = { code: 'en', name: 'English', prob: 1 };
  if (mode !== 'en') {
    post('status', { text: 'Detecting language…' });
    // Detect on real speech (the longest segment), not on leading silence or ringing.
    const probe = segs.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a), segs[0]);
    try { lang = await detectLanguage(leveled.subarray(probe.start, probe.end)); } catch (e) { lang = { code: null, name: 'Unknown', prob: 0 }; }
    post('language', lang);
  }
  // English speech is always transcribed (never "translated", which degrades English); translate only real non-English.
  const translate = mode !== 'en' && !!lang.code && lang.code !== 'en';
  const base = { task: translate ? 'translate' : 'transcribe', language: translate ? lang.code : 'en', return_timestamps: false };
  const verb = translate ? 'Translating ' + lang.name + ' → English' : 'Transcribing';
  const parts = [];
  for (let i = 0; i < segs.length; i++) {
    const piece = leveled.subarray(segs[i].start, segs[i].end);
    post('status', { text: verb + (segs.length > 1 ? ' (part ' + (i + 1) + ' of ' + segs.length + ')' : '') + '…' });
    const opts = { ...base };
    let live = '';
    try {
      opts.streamer = new WhisperTextStreamer(pipe.tokenizer, { skip_prompt: true, callback_function: (txt) => { live += txt; post('partial', { text: (parts.join(' ') + ' ' + live).trim() }); } });
    } catch {}
    const text = await decodeSegment(piece, base, !translate, opts.streamer || null, runPipe);
    if (text) parts.push(text);
    post('partial', { text: parts.join(' ') });
  }
  const text = parts.join(' ').replace(/\s+/g, ' ').trim();
  post('result', { text, language: lang, translated: translate, device, seconds: (performance.now() - t0) / 1000, durationS, segments: segs.length });
}

self.addEventListener('message', async (ev) => {
  const msg = ev.data || {};
  try {
    if (msg.type === 'load') await load(msg);
    else if (msg.type === 'transcribe') {
      await load(msg); // no-op when this model is already loaded; otherwise disposes the old pipeline first (never two models in RAM)
      await transcribe(msg);
    }
  } catch (e) {
    const name = (e && e.name) || '';
    const raw = (e && e.message) || String(e);
    const quota = name === 'QuotaExceededError' || /quota/i.test(raw);
    post('error', { message: quota ? 'This phone is out of storage space for the Whisper model. Free up space (or tap Clear cached models in Transcription settings), then try again.' : raw });
  }
});
