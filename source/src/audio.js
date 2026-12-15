// Caldwell Notes — client-side audio decoding → 16 kHz mono Float32Array
export const TARGET_SR = 16000;

function isAmr(name, bytes) {
  const head = String.fromCharCode(...bytes.subarray(0, 6));
  return /\.amr$/i.test(name || '') || head === '#!AMR\n';
}

async function resampleAudioBuffer(audioBuffer) {
  const length = Math.max(1, Math.ceil(audioBuffer.duration * TARGET_SR));
  const off = new OfflineAudioContext(1, length, TARGET_SR);
  const src = off.createBufferSource();
  src.buffer = audioBuffer;
  src.connect(off.destination); // downmixes to mono
  src.start();
  const rendered = await off.startRendering();
  return rendered.getChannelData(0).slice();
}

async function decodeAmr(bytes) {
  const mod = await import('benz-amr-recorder');
  const BenzAMRRecorder = mod.default || mod;
  const amr = new BenzAMRRecorder();
  const samples = await Promise.race([
    amr.decodeAMRAsync(bytes),
    new Promise((_, rej) => setTimeout(() => rej(new Error('AMR decode timed out')), 60000)),
  ]);
  if (!samples || !samples.length) throw new Error('AMR-NB decode failed (file may be AMR-WB or damaged)');
  const buf = new AudioBuffer({ length: samples.length, numberOfChannels: 1, sampleRate: 8000 });
  buf.copyToChannel(samples instanceof Float32Array ? samples : Float32Array.from(samples), 0);
  return buf;
}


let sharedCtx = null;
function audioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error('This browser cannot decode audio.');
  if (!sharedCtx || sharedCtx.state === 'closed') sharedCtx = new Ctx();
  return sharedCtx;
}

/** Call from a user gesture. Safari keeps a new AudioContext suspended until then, and a suspended context can fail to decode. */
export function unlockAudio() {
  try {
    const ctx = audioContext();
    if (ctx.state === 'suspended' && ctx.resume) ctx.resume().catch(() => {});
  } catch {}
}

function decodeAudioDataCompat(ctx, data) {
  // Safari used to support only the callback form; pass both and settle once.
  return new Promise((resolve, reject) => {
    let settled = false;
    const ok = (buf) => { if (!settled) { settled = true; resolve(buf); } };
    const bad = (err) => { if (!settled) { settled = true; reject(err || new Error('decode failed')); } };
    try {
      const p = ctx.decodeAudioData(data, ok, bad);
      if (p && typeof p.then === 'function') p.then(ok, bad);
    } catch (e) { bad(e); }
  });
}

const withTimeout = (promise, ms, label) => Promise.race([promise, new Promise((_, rej) => setTimeout(() => rej(new Error(label + ' timed out')), ms))]);

async function decodeWithWebAudio(ab, file) {
  const errors = [];
  try {
    const ctx = audioContext();
    // Without a user gesture (e.g. a recording shared into the app) resume() can stay pending forever: don't wait on it.
    // decodeAudioData works on a suspended context.
    if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume().catch(() => {}); } catch {} }
    return await withTimeout(decodeAudioDataCompat(ctx, ab.slice(0)), 20000, 'Audio decode');
  } catch (e) { errors.push(e); }
  // Fallback: OfflineAudioContext can decode when a live AudioContext is suspended or was interrupted (calls, Siri, lock screen).
  try {
    const off = new OfflineAudioContext(1, 1, TARGET_SR);
    return await withTimeout(decodeAudioDataCompat(off, ab.slice(0)), 20000, 'Audio decode');
  } catch (e) { errors.push(e); }
  // Last fallback: a fresh context, in case the shared one was closed by the system.
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    try {
      if (ctx.state === 'suspended' && ctx.resume) { try { ctx.resume().catch(() => {}); } catch {} }
      return await withTimeout(decodeAudioDataCompat(ctx, ab.slice(0)), 20000, 'Audio decode');
    } finally { try { ctx.close(); } catch {} }
  } catch (e) { errors.push(e); }
  throw new Error('This browser can\'t decode "' + (file.name || 'audio') + '" (' + (file.type || 'unknown type') + '). Try .m4a, .mp3, .wav, .ogg, .webm, .aac, .flac or .amr, or paste the transcript instead.');
}

/** Decode any supported audio Blob/File into 16 kHz mono Float32Array. */
export async function decodeAudioFile(file) {
  const ab = await file.arrayBuffer();
  const bytes = new Uint8Array(ab);
  let audioBuffer;
  if (isAmr(file.name, bytes)) {
    if (String.fromCharCode(...bytes.subarray(0, 9)) === '#!AMR-WB\n') throw new Error('This is AMR-WB (wideband). Only AMR-NB voicemail files are supported; convert it to .m4a/.wav or paste the transcript.');
    audioBuffer = await decodeAmr(bytes);
  } else {
    audioBuffer = await decodeWithWebAudio(ab, file);
  }
  const samples = await resampleAudioBuffer(audioBuffer);
  return { samples, duration: audioBuffer.duration, sourceRate: audioBuffer.sampleRate };
}
