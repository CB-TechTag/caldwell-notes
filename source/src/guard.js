// Caldwell Notes — segment quality guard (see worker.js). Pure logic + injected decoder so Node tests can reuse it.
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

// ---- Segment quality guard -------------------------------------------------------------------
// The phone-safe 4-bit encoder occasionally derails on a stretch of a call: decoding loops, non-Latin
// junk, "[BLANK_AUDIO]" markers, a near-empty result for a stretch full of speech, or an internal
// "token_ids must be a non-empty array" error. Such stretches are re-decoded (loop suppression, then
// shorter re-split pieces) and the best candidate is kept. A bad stretch never fails the whole run.

// Seconds of actual speech (frames above the noise floor) inside a piece.
export function speechSeconds(piece) {
  const FRAME = 480;
  const n = Math.floor(piece.length / FRAME);
  if (!n) return 0;
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * FRAME; j < (i + 1) * FRAME; j++) s += piece[j] * piece[j]; rms[i] = Math.sqrt(s / FRAME); }
  const sorted = Array.from(rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(n * 0.1)] || 0, loud = sorted[Math.floor(n * 0.95)] || 0;
  const thr = Math.max(floor + (loud - floor) * 0.15, 0.01);
  let c = 0; for (let i = 0; i < n; i++) if (rms[i] > thr) c++;
  return c * FRAME / 16000;
}

function words(t) { return t.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/).filter(Boolean); }

function repeatedShare(ws) {
  // share of words that sit inside an immediately repeated n-gram run (n = 1..6, run >= 2 repeats)
  const inLoop = new Uint8Array(ws.length);
  for (let n = 1; n <= 6; n++) {
    for (let i = n; i + n <= ws.length; i++) {
      let reps = 0, j = i;
      while (j + n <= ws.length && ws.slice(j, j + n).join(' ') === ws.slice(j - n, j).join(' ')) { reps++; j += n; }
      if (reps >= (n === 1 ? 3 : 2)) for (let k = i - n; k < j; k++) inLoop[k] = 1;
    }
  }
  let c = 0; for (const v of inLoop) c += v;
  return ws.length ? c / ws.length : 0;
}

const FOREIGN_SCRIPT_RX = /[^\P{L}A-Za-z\u00C0-\u00FF]|[\u0102\u0103\u0110\u0111\u0128\u0129\u0168\u0169\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/u;

/** Returns { bad, score, reasons }. Higher score = better. */
export function assessSegment(text, speechS, english) {
  const t = String(text || '').trim();
  const ws = words(t);
  const reasons = [];
  let score = 100;
  if (!t || !ws.length) {
    if (speechS >= 1.5) { reasons.push('empty'); score -= 100; }
    return { bad: reasons.length > 0, score, reasons };
  }
  const rep = repeatedShare(ws);
  if (rep >= 0.25 || looksLooped(t)) { reasons.push('loop'); score -= 60 + 40 * rep; }
  const chars = Array.from(t.replace(/\s/g, ''));
  const junk = chars.filter((ch) => !/[A-Za-z0-9.,!?'’"\-:;%&$\/()]/.test(ch)).length;
  if (english && chars.length && junk / chars.length > 0.02) { reasons.push('non-latin'); score -= 50 + 200 * junk / chars.length; }
  // A single stray CJK / Hangul / Kana / Vietnamese-diacritic token ("như", "있는", "畜") in an English
  // segment means that stretch derailed, even when it is well under the 2% junk ratio. English-only check.
  if (english && FOREIGN_SCRIPT_RX.test(t)) { if (!reasons.includes('non-latin')) reasons.push('non-latin'); score -= 45; }
  // Punctuation soup / stray quote fragments ("(..... 'B... (. (") typical of a derailed decode.
  const soup = (t.match(/\.{3,}|…/g) || []).length + (t.match(/(?:^|\s)[^A-Za-z0-9\s]+(?=\s|$)/g) || []).length;
  if (soup >= 3 && soup / Math.max(1, ws.length) > 0.12) { reasons.push('punct-soup'); score -= 40; }
  if (/\[(?:BLANK_AUDIO|INAUDIBLE|MUSIC|SOUND)[^\]]*\]|\(music\)|♪/i.test(t)) { reasons.push('marker'); score -= 40; }
  if (/\[ERR/.test(t)) { reasons.push('error'); score -= 100; }
  const wps = speechS > 0 ? ws.length / speechS : ws.length;
  if (speechS >= 4 && wps < 0.75) { reasons.push('too-short'); score -= 50 + 20 * (0.75 - wps); }
  if (speechS >= 2 && wps > 5.5) { reasons.push('too-long'); score -= 40; }
  // mild preference for normal density when choosing between candidates
  score -= Math.abs(Math.min(wps, 4) - 2.5) * 2;
  return { bad: reasons.length > 0, score, reasons };
}

// Split a piece into two at the quietest 0.3 s around its middle (between 35% and 65%).
export function splitPiece(piece) {
  const FRAME = 480, n = Math.floor(piece.length / FRAME);
  if (n < 200) return [piece];
  const W = 10;
  const rms = [];
  for (let i = 0; i < n; i++) { let s = 0; for (let j = i * FRAME; j < (i + 1) * FRAME; j++) s += piece[j] * piece[j]; rms.push(Math.sqrt(s / FRAME)); }
  const lo = Math.floor(n * 0.35), hi = Math.floor(n * 0.65);
  let cut = Math.floor(n / 2), best = Infinity;
  for (let i = lo; i <= hi; i++) { let s = 0; for (let k = Math.max(0, i - W); k <= Math.min(n - 1, i + W); k++) s += rms[k]; if (s < best) { best = s; cut = i; } }
  return [piece.subarray(0, cut * FRAME), piece.subarray(cut * FRAME)];
}

async function decodeSafe(piece, opts, runPipe) {
  try {
    const out = await runPipe(piece, opts);
    return { text: ((out && out.text) || '').trim(), error: null };
  } catch (e) {
    return { text: '', error: (e && e.message) || String(e) };
  }
}

/** Decode one segment with the guard. Returns the chosen text. */
export async function decodeSegment(piece, base, english, onPartial, runPipe) {
  // Density is measured against the piece duration (minus long leading/trailing silence is not needed: pieces are
  // pause-cut). Raw "speech seconds" under-count quiet phone speech and made good outputs look too dense.
  const speechS = Math.max(speechSeconds(piece), (piece.length / 16000) * 0.6);
  const cands = [];
  const first = await decodeSafe(piece, onPartial ? { ...base, streamer: onPartial } : base, runPipe);
  const a0 = first.error ? { bad: true, score: -100, reasons: ['error'] } : assessSegment(first.text, speechS, english);
  cands.push({ text: first.text, ...a0 });
  if (!a0.bad) return first.text;
  // Retry 1: same audio with loop/repetition suppression (also recovers from internal decode errors).
  const r1 = await decodeSafe(piece, { ...base, no_repeat_ngram_size: 3, repetition_penalty: 1.15 }, runPipe);
  if (!r1.error) cands.push({ text: r1.text, ...assessSegment(r1.text, speechS, english) });
  let best = cands.reduce((a, b) => (b.score > a.score ? b : a), cands[0]);
  if (!best.bad) return best.text;
  // Retry 2: re-split into shorter pieces and decode each (each half gets one loop-suppressed retry if needed).
  const halves = splitPiece(piece);
  if (halves.length === 2) {
    const out = [];
    for (const h of halves) {
      const hs = Math.max(speechSeconds(h), (h.length / 16000) * 0.6);
      let d = await decodeSafe(h, base, runPipe);
      let q = d.error ? { bad: true, score: -100 } : assessSegment(d.text, hs, english);
      if (q.bad) {
        const d2 = await decodeSafe(h, { ...base, no_repeat_ngram_size: 3, repetition_penalty: 1.15 }, runPipe);
        if (!d2.error) { const q2 = assessSegment(d2.text, hs, english); if (q2.score > q.score) { d = d2; q = q2; } }
      }
      out.push({ text: d.text, q, hs });
    }
    const joined = out.map((o) => o.text).filter(Boolean).join(' ');
    const qj = assessSegment(joined, speechS, english);
    cands.push({ text: joined, ...qj });
  }
  best = cands.reduce((a, b) => (b.score > a.score + 1e-9 ? b : a), cands[0]);
  return best.text;
}

