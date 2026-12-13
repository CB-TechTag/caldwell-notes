// Caldwell Notes — split long recordings at pauses so Whisper sees each stretch of speech exactly once.
// Transformers.js' built-in chunk_length_s/stride merging drops or duplicates words at the 30 s seams
// (on Carson's real calls it silently lost whole sentences, e.g. the room numbers in a 74 s call).
export const SR = 16000;
const FRAME = 480; // 30 ms

function frameRms(a) {
  const n = Math.floor(a.length / FRAME);
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * FRAME, e = j + FRAME; j < e; j++) s += a[j] * a[j]; r[i] = Math.sqrt(s / FRAME); }
  return r;
}

/** Remove DC offset and bring quiet recordings up to a healthy level (peak ≈ 0.9, gain capped at 20×). */
export function levelAudio(a) {
  let mean = 0; for (let i = 0; i < a.length; i++) mean += a[i]; mean /= a.length || 1;
  let peak = 0; for (let i = 0; i < a.length; i++) { const x = Math.abs(a[i] - mean); if (x > peak) peak = x; }
  const g = peak > 0 ? Math.min(0.9 / peak, 20) : 1;
  const o = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) o[i] = (a[i] - mean) * g;
  return o;
}

/**
 * Pause-aware segmentation: segments of at most maxS seconds, each cut in the quietest 0.3 s stretch
 * between minS and maxS. Segments with no speech energy are skipped (silence makes Whisper hallucinate).
 */
export function segmentAudio(a, { minS = 14, maxS = 28 } = {}) {
  const rms = frameRms(a);
  const n = rms.length;
  if (!n) return [{ start: 0, end: a.length }];
  const sorted = Array.from(rms).sort((x, y) => x - y);
  const floor = sorted[Math.floor(n * 0.1)] || 0;
  const loud = sorted[Math.floor(n * 0.95)] || 0;
  const speechThr = floor + (loud - floor) * 0.15;
  const W = 10; // 0.3 s smoothing window
  const smooth = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) { s += rms[k]; c++; } smooth[i] = s / c; }
  const fps = SR / FRAME;
  const segs = [];
  let start = 0;
  while (start < n) {
    if ((n - start) / fps <= maxS) { segs.push([start, n]); break; }
    const lo = start + Math.floor(minS * fps), hi = Math.min(n - 1, start + Math.floor(maxS * fps));
    let cut = hi, best = Infinity;
    for (let i = lo; i <= hi; i++) if (smooth[i] < best - 1e-9) { best = smooth[i]; cut = i; }
    segs.push([start, cut]);
    start = cut;
  }
  const out = [];
  for (const [s, e] of segs) {
    let speech = 0; for (let i = s; i < e; i++) if (rms[i] > speechThr) speech++;
    if (speech / fps < 0.3) continue; // < 0.3 s of anything above the noise floor: skip
    out.push({ start: s * FRAME, end: Math.min(a.length, e * FRAME + FRAME) });
  }
  return out.length ? out : [{ start: 0, end: a.length }];
}
