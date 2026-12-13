// Moonlit Tackle — all sound synthesised with WebAudio, no audio files.
'use strict';

const Sound = (() => {
  let ctx = null, master = null, muted = false;
  function ensure() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return true; }
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
      return true;
    } catch { return false; }
  }
  function tone(freq, dur, type = 'sine', vol = 0.25, slideTo = null, delay = 0) {
    if (muted || !ensure()) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol = 0.2, freq = 800, delay = 0) {
    if (muted || !ensure()) return;
    const t = ctx.currentTime + delay;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.value = vol;
    src.connect(f); f.connect(g); g.connect(master); src.start(t);
  }
  return {
    get muted() { return muted; },
    toggleMute() { muted = !muted; return muted; },
    unlock() { ensure(); },
    cast()  { noise(0.35, 0.12, 1400); tone(500, 0.3, 'sine', 0.05, 900); },
    splash(big = false) { noise(big ? 0.5 : 0.28, big ? 0.35 : 0.2, 600); tone(220, 0.18, 'sine', 0.12, 90); },
    nibble(){ tone(880, 0.07, 'triangle', 0.12); },
    bite()  { tone(1320, 0.12, 'square', 0.14); tone(1760, 0.16, 'square', 0.12, null, 0.1); noise(0.3, 0.25, 700); },
    hook()  { tone(300, 0.15, 'triangle', 0.25, 700); noise(0.25, 0.3, 900); },
    reelTick() { tone(1900, 0.03, 'square', 0.045); },
    surge() { tone(160, 0.35, 'sawtooth', 0.1, 90); noise(0.35, 0.18, 500); },
    snap()  { tone(1400, 0.1, 'square', 0.2, 200); noise(0.2, 0.25, 2000); },
    escape(){ tone(600, 0.4, 'sine', 0.16, 180); noise(0.4, 0.2, 550); },
    catchFanfare(tier = 0) {
      const base = [523, 659, 784, 1047];
      base.forEach((f, i) => tone(f, 0.28, 'triangle', 0.22, null, i * 0.11));
      if (tier >= 2) [1319, 1568].forEach((f, i) => tone(f, 0.4, 'triangle', 0.2, null, 0.45 + i * 0.13));
      noise(0.5, 0.22, 650, 0.05);
    },
    coin()  { tone(1568, 0.09, 'square', 0.1); tone(2093, 0.18, 'square', 0.1, null, 0.07); },
    buy()   { tone(784, 0.1, 'triangle', 0.18); tone(1175, 0.16, 'triangle', 0.18, null, 0.08); },
    deny()  { tone(220, 0.16, 'square', 0.12); tone(185, 0.2, 'square', 0.12, null, 0.12); },
    click() { tone(950, 0.05, 'triangle', 0.1); },
    dayEnd(){ [392, 494, 587, 784].forEach((f, i) => tone(f, 0.45, 'sine', 0.18, null, i * 0.16)); },
  };
})();
