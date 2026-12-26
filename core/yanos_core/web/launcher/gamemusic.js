// Music for YanOS games, composed in the browser (Web Audio): no files, nothing to license. Each style is a small
// arrangement — chords, bass, an arpeggio, a melody that wanders over the scale, light drums — played by a step
// sequencer that looks a little ahead, so it never stutters. Yan.music.play("gems" | "jani" | "blockpost" | "survival"),
// Yan.music.stop(). Quiet by design: it sits under the game's own sounds.
(function () {
  const N = (m) => 440 * Math.pow(2, (m - 69) / 12);                // MIDI note -> Hz
  const STYLES = {
    // bright and sparkly: C major, I–vi–IV–V
    gems: { bpm: 104, root: 60, scale: [0, 2, 4, 7, 9], chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]],
      pad: "sine", padGain: 0.05, arp: "triangle", arpGain: 0.06, arpPat: [0, 1, 2, 1, 3, 2, 1, 2], bass: true, bassGain: 0.12,
      drums: { kick: [0, 8], hat: [2, 6, 10, 14], snare: [4, 12] }, melody: 0.45, bell: true },
    // a dreamy music box: D major, I–vi–IV–V, slower, no drums
    jani: { bpm: 84, root: 62, scale: [0, 2, 4, 7, 9, 11], chords: [[0, 4, 7], [-3, 0, 4], [-7, -3, 0], [-5, -1, 2]],
      pad: "sine", padGain: 0.055, arp: "sine", arpGain: 0.07, arpPat: [0, 2, 1, 2, 3, 2, 1, 2], bass: true, bassGain: 0.08,
      drums: { shaker: [2, 6, 10, 14] }, melody: 0.35, bell: true },
    // tense and driving: A minor, i–i–VI–V
    blockpost: { bpm: 112, root: 57, scale: [0, 3, 5, 7, 10], chords: [[0, 3, 7], [0, 3, 7], [-4, 0, 3], [-5, -1, 2]],
      pad: "sawtooth", padGain: 0.025, arp: "square", arpGain: 0.025, arpPat: [0, 0, 1, 0, 2, 0, 1, 0], bass: true, bassGain: 0.14, bassSaw: true,
      drums: { kick: [0, 4, 8, 12], hat: [2, 6, 10, 14], snare: [4, 12] }, melody: 0.15 },
    // the night of the dead: D minor drones, a heartbeat, far-off high notes
    survival: { bpm: 88, root: 50, scale: [0, 1, 5, 7, 8], chords: [[0, 7, 12], [0, 7, 12], [1, 8, 13], [-2, 5, 10]],
      pad: "sawtooth", padGain: 0.03, arp: null, bass: true, bassGain: 0.1, bassSaw: true,
      drums: { kick: [0, 2], low: true }, melody: 0.12, eerie: true },
  };
  let ac = null, out = null, timer = 0, style = null, step = 0, next = 0, cur = "";

  function ensure() {
    if (ac) return true;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 3;
      out = ac.createGain(); out.gain.value = 0;
      const verb = ac.createConvolver(), len = ac.sampleRate * 2.2, buf = ac.createBuffer(2, len, ac.sampleRate);
      for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
      verb.buffer = buf;
      const wet = ac.createGain(); wet.gain.value = 0.22;
      out.connect(comp); out.connect(verb); verb.connect(wet); wet.connect(comp); comp.connect(ac.destination);
      return true;
    } catch (e) { return false; }
  }
  function tone(type, freq, t, dur, gain, { attack = 0.01, filter = 0, detune = 0 } = {}) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let node = o;
    if (filter) { const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = filter; o.connect(f); node = f; }
    node.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(t, dur, gain, freq, type = "highpass") {
    const len = Math.max(1, Math.floor(ac.sampleRate * dur)), buf = ac.createBuffer(1, len, ac.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = buf; f.type = type; f.frequency.value = freq; g.gain.value = gain;
    s.connect(f); f.connect(g); g.connect(out); s.start(t);
  }
  function kick(t, gain, low) {
    const o = ac.createOscillator(), g = ac.createGain();
    o.frequency.setValueAtTime(low ? 90 : 140, t); o.frequency.exponentialRampToValueAtTime(low ? 38 : 45, t + 0.18);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.4);
  }
  function play16(i, t) {
    const S = style, beat = 60 / S.bpm / 4, bar = Math.floor(i / 16) % S.chords.length, pos = i % 16, ch = S.chords[bar];
    if (pos === 0) {                                                       // the chord for the bar: a soft pad
      ch.forEach((n, k) => tone(S.pad, N(S.root + n), t, beat * 16, S.padGain, { attack: 0.6, filter: S.pad === "sawtooth" ? 900 : 0, detune: k * 4 - 4 }));
    }
    if (S.bass && pos % 4 === 0) tone(S.bassSaw ? "sawtooth" : "sine", N(S.root - 12 + ch[0]), t, beat * (pos % 8 ? 2.5 : 3.5), S.bassGain, { filter: S.bassSaw ? 420 : 0 });
    if (S.arp && pos % 2 === 0) {
      const k = S.arpPat[(pos / 2) % S.arpPat.length], n = k < 3 ? ch[k] : ch[0] + 12;
      tone(S.arp, N(S.root + 12 + n), t, beat * 1.8, S.arpGain, { attack: 0.005, filter: S.arp === "square" ? 1400 : 0 });
    }
    if (S.melody && pos % 4 === 2 && Math.random() < S.melody) {           // a melody wandering over the scale
      const deg = S.scale[Math.floor(Math.random() * S.scale.length)], oct = S.eerie ? 24 : 24;
      if (S.bell) { tone("sine", N(S.root + oct + deg), t, beat * 6, 0.05, { attack: 0.004 }); tone("sine", N(S.root + oct + 12 + deg) * 1.003, t, beat * 3, 0.015, { attack: 0.004 }); }
      else tone(S.eerie ? "sine" : "triangle", N(S.root + oct + deg), t, beat * (S.eerie ? 10 : 4), S.eerie ? 0.03 : 0.035, { attack: S.eerie ? 0.8 : 0.01 });
    }
    const D = S.drums || {};
    if (D.kick && D.kick.includes(pos)) kick(t, D.low ? 0.32 : 0.28, D.low);
    if (D.snare && D.snare.includes(pos)) noise(t, 0.16, 0.08, 1800, "bandpass");
    if (D.hat && D.hat.includes(pos)) noise(t, 0.04, 0.035, 7000);
    if (D.shaker && D.shaker.includes(pos)) noise(t, 0.07, 0.02, 5000);
  }
  function tick() {
    if (!style) return;
    while (next < ac.currentTime + 0.12) { play16(step, next); step++; next += 60 / style.bpm / 4; }
  }

  function play(name) {
    if (!STYLES[name] || window.YanPlayer?.playing || !ensure()) return;   // the person's own music wins
    if (cur === name && timer) return;
    stop(true);
    cur = name; style = STYLES[name]; step = 0;
    ac.resume?.();
    next = ac.currentTime + 0.1;
    out.gain.cancelScheduledValues(ac.currentTime); out.gain.setValueAtTime(out.gain.value, ac.currentTime); out.gain.linearRampToValueAtTime(0.9, ac.currentTime + 1.5);
    timer = setInterval(tick, 30);
  }
  function stop(now) {
    if (!ac) return;
    clearInterval(timer); timer = 0; style = null; cur = "";
    out.gain.cancelScheduledValues(ac.currentTime); out.gain.setValueAtTime(out.gain.value, ac.currentTime);
    out.gain.linearRampToValueAtTime(0, ac.currentTime + (now ? 0.05 : 0.8));
  }
  document.addEventListener("visibilitychange", () => { if (!ac) return; document.hidden ? ac.suspend?.() : ac.resume?.(); });
  window.Yan = window.Yan || {};
  window.Yan.music = { play, stop, playing: () => cur };
})();
