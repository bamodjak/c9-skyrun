// All sounds are synthesized live with WebAudio: no audio files, no licensing.

let ctx = null;
let master = null;
let enabled = true;

export function setSoundEnabled(on) {
  enabled = !!on;
  if (master) master.gain.value = enabled ? 0.5 : 0;
}

/** Must be called from a user gesture (first tap) on mobile browsers. */
export function unlockAudio() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.5 : 0;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") ctx.resume();
}

/**
 * @param {number} freq
 * @param {{type?: OscillatorType, dur?: number, vol?: number, slideTo?: number|null, delay?: number}} [opts]
 */
function tone(freq, { type = "sine", dur = 0.12, vol = 0.4, slideTo = null, delay = 0 } = {}) {
  if (!ctx || !enabled) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}

export const sfx = {
  pop(streak = 0) {
    const f = 520 * Math.pow(1.03, Math.min(streak, 24));
    tone(f, { type: "triangle", dur: 0.09, vol: 0.35, slideTo: f * 1.8 });
  },
  gold() {
    tone(880, { type: "sine", dur: 0.12, vol: 0.3 });
    tone(1320, { type: "sine", dur: 0.18, vol: 0.3, delay: 0.07 });
    tone(1760, { type: "sine", dur: 0.22, vol: 0.25, delay: 0.14 });
  },
  storm() {
    tone(140, { type: "sawtooth", dur: 0.28, vol: 0.3, slideTo: 60 });
  },
  miss() {
    tone(220, { type: "sine", dur: 0.06, vol: 0.12, slideTo: 180 });
  },
  tick() {
    tone(660, { type: "square", dur: 0.07, vol: 0.12 });
  },
  go() {
    tone(990, { type: "square", dur: 0.18, vol: 0.16 });
  },
  phase() {
    tone(392, { type: "triangle", dur: 0.14, vol: 0.2 });
    tone(587, { type: "triangle", dur: 0.2, vol: 0.2, delay: 0.1 });
  },
  end() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, { type: "triangle", dur: 0.25, vol: 0.22, delay: i * 0.11 }));
  },
  key() {
    tone(760, { type: "triangle", dur: 0.05, vol: 0.15 });
  },
};
