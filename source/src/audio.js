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

/** Decode any supported audio Blob/File into 16 kHz mono Float32Array. */
export async function decodeAudioFile(file) {
  const ab = await file.arrayBuffer();
  const bytes = new Uint8Array(ab);
  let audioBuffer;
  if (isAmr(file.name, bytes)) {
    if (String.fromCharCode(...bytes.subarray(0, 9)) === '#!AMR-WB\n') throw new Error('This is AMR-WB (wideband). Only AMR-NB voicemail files are supported; convert it to .m4a/.wav or paste the transcript.');
    audioBuffer = await decodeAmr(bytes);
  } else {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    try {
      audioBuffer = await ctx.decodeAudioData(ab.slice(0));
    } catch (e) {
      throw new Error('This browser can\'t decode "' + (file.name || 'audio') + '" (' + (file.type || 'unknown type') + '). Try .m4a, .mp3, .wav, .ogg, .webm, .aac, .flac or .amr, or paste the transcript instead.');
    } finally {
      try { ctx.close(); } catch {}
    }
  }
  const samples = await resampleAudioBuffer(audioBuffer);
  return { samples, duration: audioBuffer.duration, sourceRate: audioBuffer.sampleRate };
}
