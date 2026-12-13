// Caldwell Notes — on-device Whisper worker (Transformers.js v3, WebGPU → WASM fallback)
import { pipeline, env, Tensor, WhisperTextStreamer } from '@huggingface/transformers';
import { segmentAudio, levelAudio } from './segment.js';

env.allowLocalModels = false;
env.useBrowserCache = true; // model files persist in Cache Storage ("transformers-cache") for offline use

const LANG_NAMES = { en: 'English', es: 'Spanish', zh: 'Chinese', yue: 'Cantonese', vi: 'Vietnamese', tl: 'Tagalog', ko: 'Korean', ja: 'Japanese',
  ar: 'Arabic', fa: 'Persian', he: 'Hebrew', ur: 'Urdu', hi: 'Hindi', pa: 'Punjabi', pt: 'Portuguese', fr: 'French', de: 'German', it: 'Italian',
  ru: 'Russian', uk: 'Ukrainian', tr: 'Turkish', th: 'Thai', km: 'Khmer', lo: 'Lao', my: 'Burmese', id: 'Indonesian', ms: 'Malay', hy: 'Armenian',
  el: 'Greek', pl: 'Polish', nl: 'Dutch', ro: 'Romanian', ps: 'Pashto', bn: 'Bengali', ta: 'Tamil', te: 'Telugu', gu: 'Gujarati', sw: 'Swahili',
  so: 'Somali', am: 'Amharic', haw: 'Hawaiian', ne: 'Nepali', sr: 'Serbian', hr: 'Croatian', bs: 'Bosnian', sq: 'Albanian', az: 'Azerbaijani',
  ka: 'Georgian', mn: 'Mongolian', kk: 'Kazakh', uz: 'Uzbek', jw: 'Javanese', su: 'Sundanese', la: 'Latin', cy: 'Welsh', ga: 'Irish' };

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

async function load({ model, engine, ortBase }) {
  if (ortBase) {
    env.backends.onnx.wasm.wasmPaths = ortBase; // bundled locally → works offline
    // Static hosts without COOP/COEP headers (e.g. GitHub Pages) can't use SharedArrayBuffer: stay single-threaded there.
    env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, self.navigator.hardwareConcurrency || 2) : 1;
    // The ONNX runtime .wasm (21 MB) ships gzip-compressed (5 MB) so it fits static-host upload limits; unpack once per worker.
    if (!env.backends.onnx.wasm.wasmBinary) {
      const res = await fetch(ortBase + 'ort-wasm-simd-threaded.jsep.wasm.bin');
      if (!res.ok) throw new Error('Could not load ONNX runtime (' + res.status + ')');
      let buf = await res.arrayBuffer();
      const head = new Uint8Array(buf, 0, 2);
      if (head[0] === 0x1f && head[1] === 0x8b) { // still gzipped (a host that already unpacked it would send raw wasm)
        buf = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      }
      env.backends.onnx.wasm.wasmBinary = buf;
    }
  }
  const gpu = engine === 'wasm' ? null : await webgpuInfo();
  const want = gpu ? 'webgpu' : 'wasm';
  const key = model + '|' + want;
  if (pipe && loadedKey === key) { post('ready', { device, model }); return; }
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
    const dtype = { encoder_model: small && (dev === 'wasm' || (gpu && gpu.f16)) ? 'fp16' : 'fp32', decoder_model_merged: 'q4' };
    post('status', { text: 'Loading ' + model.split('/').pop() + ' on ' + (dev === 'webgpu' ? 'WebGPU' : 'CPU (WASM)') + '…' });
    return pipeline('automatic-speech-recognition', model, { device: dev, dtype, progress_callback });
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
  loadedKey = model + '|' + device;
  post('ready', { device, model });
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

// A decoding loop (same few words over and over) means Whisper lost the thread on that stretch.
function looksLooped(t) {
  const words = t.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean);
  if (words.length < 12) return false;
  for (let n = 1; n <= 6; n++) {
    let run = 0;
    for (let i = n; i + n <= words.length; i += n) {
      if (words.slice(i, i + n).join(' ') === words.slice(i - n, i).join(' ')) { if (++run >= 3) return true; } else run = 0;
    }
  }
  return new Set(words).size / words.length < 0.3;
}

async function runPipe(audio, opts) {
  try {
    return await pipe(audio, opts);
  } catch (e) {
    if (device !== 'webgpu') throw e;
    post('status', { text: 'WebGPU run failed, retrying on CPU…' });
    await load({ model: loadedKey.split('|')[0], engine: 'wasm' });
    const { streamer, ...rest } = opts;
    return await pipe(audio, rest);
  }
}

async function transcribe({ audio, mode }) {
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
    let text = ((await runPipe(piece, opts)).text || '').trim();
    if (looksLooped(text)) {
      // Retry that stretch with loop suppression rather than passing a stuck loop on to the note.
      const retry = ((await runPipe(piece, { ...base, no_repeat_ngram_size: 3, repetition_penalty: 1.15 })).text || '').trim();
      if (retry) text = retry;
    }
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
      if (!pipe) await load(msg);
      await transcribe(msg);
    }
  } catch (e) {
    post('error', { message: (e && e.message) || String(e) });
  }
});
