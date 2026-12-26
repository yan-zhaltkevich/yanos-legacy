// Studio synth: songs and game sounds made from a small JSON description, with no service and no samples.
// The same file runs in the Studio page (window.YanSynth), in the yanos-studio MCP server on a computer and in tests
// (Node: module.exports), so a song an agent writes sounds the same as the one a person edits in the composer.
//
// A song: { bpm, key: "A", scale: "minor", steps: 16 (per bar), bars: 4, repeat: 1, swing: 0..0.5,
//   tracks: [{ inst: "kick", vol: 0.9, notes: [[step, degree, length], ...], oct: 4 }, ...] }
// `degree` counts notes of the scale from the key (0 = the key note, 7 = an octave up in a 7-note scale); drums
// ignore it. Instruments: kick snare hat clap tom | bass lead pluck pad bell arp.
(function (root) {
  const SCALES = {
    major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10],
    harmonic: [0, 2, 3, 5, 7, 8, 11], pentatonic: [0, 2, 4, 7, 9], minpenta: [0, 3, 5, 7, 10], blues: [0, 3, 5, 6, 7, 10],
  };
  const KEYS = { C: 0, "C#": 1, D: 2, "D#": 3, E: 4, F: 5, "F#": 6, G: 7, "G#": 8, A: 9, "A#": 10, B: 11 };
  const DRUMS = ["kick", "snare", "hat", "clap", "tom"];
  const INSTRUMENTS = [...DRUMS, "bass", "lead", "pluck", "pad", "bell", "arp"];

  function freq(key, scale, degree, oct) {
    const sc = SCALES[scale] || SCALES.minor, n = sc.length;
    const o = Math.floor(degree / n), d = ((degree % n) + n) % n;
    const midi = 12 * (oct + 1 + o) + (KEYS[key] ?? 9) + sc[d];
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  // a small seeded noise, so the same song renders to the same bytes everywhere
  function noiseGen(seed) { let a = seed >>> 0 || 1; return () => { a ^= a << 13; a ^= a >>> 17; a ^= a << 5; return ((a >>> 0) / 4294967296) * 2 - 1; }; }

  /** One note of an instrument, added into `out` from sample `at`. */
  function voice(out, at, rate, inst, f, dur, vol, rnd) {
    const add = (i, v) => { if (at + i < out.length) out[at + i] += v * vol; };
    const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));
    switch (inst) {
      case "kick": { const n = Math.floor(rate * 0.45); let ph = 0; for (let i = 0; i < n; i++) { const t = i / rate; ph += (45 + 110 * Math.exp(-t * 28)) / rate; add(i, Math.sin(2 * Math.PI * ph) * Math.exp(-t * 7) * 1.1 + (i < 40 ? rnd() * 0.3 * (1 - i / 40) : 0)); } return; }
      case "snare": { const n = Math.floor(rate * 0.25); let lp = 0; for (let i = 0; i < n; i++) { const t = i / rate, x = rnd(); lp += (x - lp) * 0.5; add(i, ((x - lp) * 0.8 * Math.exp(-t * 18)) + Math.sin(2 * Math.PI * 185 * t) * 0.45 * Math.exp(-t * 30)); } return; }
      case "hat": { const n = Math.floor(rate * (dur > 1 ? 0.18 : 0.06)); let lp = 0; for (let i = 0; i < n; i++) { const t = i / rate, x = rnd(); lp += (x - lp) * 0.35; add(i, (x - lp) * 0.35 * Math.exp(-t * (dur > 1 ? 18 : 60))); } return; }
      case "clap": { const n = Math.floor(rate * 0.22); for (let i = 0; i < n; i++) { const t = i / rate, burst = t < 0.03 ? (Math.floor(t * 100) % 1 === 0 ? 1 : 0.6) : 1; add(i, rnd() * 0.5 * burst * Math.exp(-t * 22)); } return; }
      case "tom": { const n = Math.floor(rate * 0.35); let ph = 0; for (let i = 0; i < n; i++) { const t = i / rate; ph += (f * 0.5 + 60 * Math.exp(-t * 20)) / rate; add(i, Math.sin(2 * Math.PI * ph) * Math.exp(-t * 9) * 0.8); } return; }
      case "pluck": {                                     // Karplus–Strong string
        const p = Math.max(2, Math.round(rate / f)), buf = new Float32Array(p); for (let i = 0; i < p; i++) buf[i] = rnd();
        const n = Math.floor(rate * Math.max(0.3, dur + 0.4)); let k = 0;
        for (let i = 0; i < n; i++) { const j = k % p, nx = (k + 1) % p, v = buf[j]; buf[j] = (v + buf[nx]) * 0.498; add(i, v * 0.6 * (i > rate * (dur + 0.3) ? Math.exp(-(i / rate - dur - 0.3) * 20) : 1)); k++; }
        return;
      }
      default: {                                          // the tonal instruments
        const n = Math.floor(rate * (dur + (inst === "pad" ? 0.9 : inst === "bell" ? 1.2 : 0.25)));
        let ph = 0, ph2 = 0, ph3 = 0, lp = 0;
        for (let i = 0; i < n; i++) {
          const t = i / rate, held = t < dur, rel = held ? 1 : Math.exp(-(t - dur) * (inst === "pad" ? 4 : 14));
          let v = 0;
          if (inst === "bass") { ph += f / rate; const saw = 2 * (ph % 1) - 1; lp += (saw - lp) * (0.08 + 0.25 * Math.exp(-t * 9)); v = (lp * 0.9 + Math.sin(2 * Math.PI * ph) * 0.5) * env(t, 0.005, 0.6) * rel; }
          else if (inst === "lead") { const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t) * Math.min(1, t * 3); ph += f * vib / rate; const sq = (ph % 1) < 0.5 ? 1 : -1; lp += (sq - lp) * 0.22; v = lp * 0.4 * env(t, 0.01, 1.5) * rel; }
          else if (inst === "arp") { ph += f / rate; const sq = (ph % 1) < 0.25 ? 1 : -1; v = sq * 0.22 * Math.exp(-t * 6) * rel; }
          else if (inst === "pad") { ph += f / rate; ph2 += f * 1.006 / rate; ph3 += f * 0.497 / rate; const s = (2 * (ph % 1) - 1) + (2 * (ph2 % 1) - 1) + 0.6 * (2 * (ph3 % 1) - 1); lp += (s - lp) * 0.04; v = lp * 0.22 * Math.min(1, t / 0.35) * rel; }
          else if (inst === "bell") { ph += f / rate; ph2 += f * 3.5 / rate; v = Math.sin(2 * Math.PI * ph + 2.2 * Math.exp(-t * 3) * Math.sin(2 * Math.PI * ph2)) * 0.35 * Math.exp(-t * 2.2); }
          add(i, v);
        }
      }
    }
  }

  /** A short room: four combs and two all-passes (Schroeder), mixed in. */
  function reverb(x, rate, mix) {
    if (!mix) return x;
    const out = new Float32Array(x.length), combs = [1557, 1617, 1491, 1422].map((d) => ({ d: Math.round(d * rate / 44100), b: null, i: 0 }));
    combs.forEach((c) => { c.b = new Float32Array(c.d); });
    const aps = [225, 556].map((d) => ({ d: Math.round(d * rate / 44100), b: new Float32Array(Math.round(d * rate / 44100)), i: 0 }));
    for (let n = 0; n < x.length; n++) {
      let s = 0;
      for (const c of combs) { const y = c.b[c.i]; c.b[c.i] = x[n] + y * 0.78; c.i = (c.i + 1) % c.d; s += y; }
      s *= 0.25;
      for (const a of aps) { const y = a.b[a.i]; const v = -s + y; a.b[a.i] = s + y * 0.5; a.i = (a.i + 1) % a.d; s = v; }
      out[n] = x[n] * (1 - mix) + s * mix;
    }
    return out;
  }

  /** The whole song as mono samples in -1..1. */
  function render(song, rate = 44100) {
    const bpm = Math.max(40, Math.min(220, Number(song.bpm) || 110)), spb = Number(song.steps) || 16, bars = Math.max(1, Math.min(64, Number(song.bars) || 4));
    const repeat = Math.max(1, Math.min(16, Number(song.repeat) || 1)), total = spb * bars;
    const stepSec = 60 / bpm * 4 / spb, swing = Math.max(0, Math.min(0.5, Number(song.swing) || 0));
    const len = Math.ceil(rate * (stepSec * total * repeat + 2.5));
    const dry = new Float32Array(len), wet = new Float32Array(len), rnd = noiseGen(song.seed || 7);
    for (const tr of song.tracks || []) {
      if (!INSTRUMENTS.includes(tr.inst)) continue;
      const vol = tr.vol ?? 0.8, oct = tr.oct ?? (tr.inst === "bass" ? 2 : tr.inst === "pad" ? 3 : 4), send = ["pad", "lead", "bell", "pluck", "arp"].includes(tr.inst);
      for (let r = 0; r < repeat; r++) {
        for (const [step, deg = 0, l = 1] of tr.notes || []) {
          if (step < 0 || step >= total) continue;
          const t = (r * total + step) * stepSec + (step % 2 ? swing * stepSec : 0);
          voice(send ? wet : dry, Math.floor(t * rate), rate, tr.inst, freq(song.key || "A", song.scale || "minor", deg, oct), l * stepSec, vol, rnd);
        }
      }
    }
    const room = reverb(wet, rate, song.reverb ?? 0.28);
    let peak = 0;
    for (let i = 0; i < len; i++) { const v = Math.tanh((dry[i] + room[i]) * 0.9); dry[i] = v; peak = Math.max(peak, Math.abs(v)); }
    const g = peak > 0 ? 0.89 / peak : 1;                // −1 dBFS
    for (let i = 0; i < len; i++) dry[i] *= g;
    return dry;
  }

  function wav(samples, rate = 44100) {
    const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const str = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    str(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, "data"); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, samples[i])) * 32767, true);
    return new Uint8Array(buf);
  }

  // Ready-made starting points; each is a normal song the composer (or an agent) can change.
  const hits = (s) => [...s].map((c, i) => (c === "x" ? [i, 0, 1] : c === "X" ? [i, 0, 2] : null)).filter(Boolean);
  const PRESETS = {
    dungeon: { bpm: 72, key: "D", scale: "harmonic", steps: 16, bars: 4, reverb: 0.45, tracks: [
      { inst: "pad", vol: 0.7, notes: [[0, 0, 16], [16, 5, 16], [32, 3, 16], [48, 4, 16]] },
      { inst: "bass", vol: 0.6, notes: [[0, 0, 6], [8, 0, 4], [16, 5, 6], [24, 5, 4], [32, 3, 6], [40, 3, 4], [48, 4, 8]] },
      { inst: "bell", vol: 0.35, oct: 5, notes: [[6, 4, 2], [14, 2, 2], [22, 7, 2], [38, 6, 2], [54, 4, 4]] },
      { inst: "tom", vol: 0.5, notes: hits("x.......x.....x.x.......x.......x.......x.....x.x.......x...x...") }] },
    battle: { bpm: 140, key: "E", scale: "phrygian", steps: 16, bars: 2, tracks: [
      { inst: "kick", vol: 1, notes: hits("x...x...x...x.x.x...x...x...x...") }, { inst: "snare", vol: 0.8, notes: hits("....x.......x.......x.......x.x.") },
      { inst: "hat", vol: 0.5, notes: hits("x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.") },
      { inst: "bass", vol: 0.8, notes: [[0, 0, 1], [2, 0, 1], [4, 1, 1], [6, 0, 1], [8, 0, 1], [10, 3, 1], [12, 1, 2], [16, 0, 1], [18, 0, 1], [20, 1, 1], [22, 0, 1], [24, 4, 2], [28, 3, 2]] },
      { inst: "lead", vol: 0.5, oct: 5, notes: [[0, 7, 3], [4, 8, 2], [6, 7, 2], [8, 5, 4], [16, 7, 3], [20, 9, 2], [22, 8, 2], [24, 7, 6]] }] },
    menu: { bpm: 112, key: "C", scale: "major", steps: 16, bars: 4, tracks: [
      { inst: "arp", vol: 0.6, oct: 5, notes: Array.from({ length: 64 }, (_, i) => [i, [0, 2, 4, 7][i % 4] + [0, 0, 5, 3][Math.floor(i / 16)] , 1]) },
      { inst: "bass", vol: 0.7, notes: [[0, 0, 4], [8, 0, 4], [16, 5, 4], [24, 5, 4], [32, 3, 4], [40, 3, 4], [48, 4, 4], [56, 4, 4]] },
      { inst: "kick", vol: 0.8, notes: hits("x.......x.......x.......x.......x.......x.......x.......x.......") },
      { inst: "hat", vol: 0.35, notes: hits("....x.......x.......x.......x.......x.......x.......x.......x...") }] },
    happy: { bpm: 124, key: "G", scale: "pentatonic", steps: 16, bars: 2, swing: 0.12, tracks: [
      { inst: "pluck", vol: 0.7, oct: 4, notes: [[0, 5, 1], [2, 7, 1], [4, 8, 1], [6, 7, 1], [8, 5, 2], [12, 4, 2], [16, 5, 1], [18, 7, 1], [20, 9, 1], [22, 8, 1], [24, 7, 4]] },
      { inst: "bass", vol: 0.6, notes: [[0, 0, 2], [4, 0, 1], [8, 3, 2], [12, 4, 2], [16, 0, 2], [20, 0, 1], [24, 4, 2], [28, 3, 2]] },
      { inst: "kick", vol: 0.8, notes: hits("x...x...x...x...x...x...x...x...") }, { inst: "clap", vol: 0.5, notes: hits("....x.......x.......x.......x...") },
      { inst: "hat", vol: 0.3, notes: hits("..x...x...x...x...x...x...x...x.") }] },
  };

  const api = { SCALES, KEYS, DRUMS, INSTRUMENTS, PRESETS, freq, render, wav };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.YanSynth = api;
})(typeof window !== "undefined" ? window : globalThis);
