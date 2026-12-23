// All sound is synthesized live with WebAudio: no audio files, no licensing.
// Sound effects are short enveloped oscillators and filtered noise; music is
// a small step sequencer with a look-ahead scheduler, one track per level
// (own tempo, scale, chord loop and instruments), with layers that build as
// the player's combo grows.

let ctx = null;
let master = null, sfxBus = null, musicBus = null, comp = null;
let noise = null;
let sfxOn = true, musicOn = true;

export function setSoundEnabled(on) {
  sfxOn = !!on;
  if (sfxBus) sfxBus.gain.value = sfxOn ? 0.55 : 0;
}

export function setMusicEnabled(on) {
  musicOn = !!on;
  if (musicBus) musicBus.gain.value = musicOn ? 0.32 : 0;
}

/** Must be called from a user gesture (first tap) on mobile browsers. */
export function unlockAudio() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ctx = new AC({ latencyHint: "interactive" });
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 4;
    master = ctx.createGain();
    master.gain.value = 0.9;
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    setSoundEnabled(sfxOn);
    setMusicEnabled(musicOn);
    sfxBus.connect(master);
    musicBus.connect(master);
    master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
}

export function suspendAudio() {
  if (ctx && ctx.state === "running") ctx.suspend().catch(() => {});
}

export function resumeAudio() {
  if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
}

/**
 * @param {number} freq
 * @param {{type?: OscillatorType, dur?: number, vol?: number, slideTo?: number|null, delay?: number, bus?: AudioNode, at?: number}} [o]
 */
function tone(freq, { type = "sine", dur = 0.12, vol = 0.4, slideTo = null, delay = 0, bus = null, at = 0 } = {}) {
  if (!ctx) return;
  const t0 = (at || ctx.currentTime) + delay;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g).connect(bus || sfxBus);
  osc.start(t0);
  osc.stop(t0 + dur + 0.03);
}

/**
 * Filtered noise burst (hats, whooshes, thunder).
 * @param {{dur?:number, vol?:number, type?:BiquadFilterType, freq?:number, freqTo?:number|null, q?:number, delay?:number, bus?:AudioNode, at?:number}} [o]
 */
function hiss({ dur = 0.1, vol = 0.3, type = "highpass", freq = 6000, freqTo = null, q = 0.8, delay = 0, bus = null, at = 0 } = {}) {
  if (!ctx || !noise) return;
  const t0 = (at || ctx.currentTime) + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t0);
  if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t0 + dur);
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(bus || sfxBus);
  src.start(t0, Math.random() * 0.5);
  src.stop(t0 + dur + 0.03);
}

const PENTA = [0, 2, 4, 7, 9];
const noteHz = (root, semis) => root * Math.pow(2, semis / 12);
function scaleHz(root, scale, deg) {
  const n = scale.length;
  const oct = Math.floor(deg / n);
  return noteHz(root, scale[((deg % n) + n) % n] + 12 * oct);
}

let lastPop = 0;

export const sfx = {
  /** Pitch climbs a pentatonic scale with the streak, so a combo is audible. */
  pop(streak = 0) {
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - lastPop < 0.025) return; // magnet multi-pops: one sound
    lastPop = now;
    const f = scaleHz(523.25, PENTA, Math.min(streak, 22));
    tone(f, { type: "triangle", dur: 0.11, vol: 0.32, slideTo: f * 1.5 });
    tone(f * 2, { type: "sine", dur: 0.06, vol: 0.08 });
    hiss({ dur: 0.03, vol: 0.08, freq: 3000 });
  },
  gold() {
    [880, 1318.5, 1760, 2637].forEach((f, i) => tone(f, { type: "sine", dur: 0.2, vol: 0.22, delay: i * 0.05 }));
  },
  swarm(i = 0) {
    tone(scaleHz(1046.5, PENTA, i % 10), { type: "sine", dur: 0.06, vol: 0.16 });
  },
  storm() {
    tone(150, { type: "sawtooth", dur: 0.32, vol: 0.3, slideTo: 55 });
    hiss({ dur: 0.45, vol: 0.35, type: "lowpass", freq: 1200, freqTo: 200 });
  },
  shielded() {
    tone(1200, { type: "square", dur: 0.05, vol: 0.12 });
    tone(2400, { type: "sine", dur: 0.4, vol: 0.18, slideTo: 1800 });
  },
  power(kind) {
    const base = { slow: 330, magnet: 440, shield: 392 }[kind] || 440;
    tone(base, { type: "triangle", dur: 0.35, vol: 0.25, slideTo: base * 3 });
    tone(base * 1.5, { type: "sine", dur: 0.3, vol: 0.14, delay: 0.08, slideTo: base * 4 });
  },
  powerEnd() {
    tone(660, { type: "sine", dur: 0.2, vol: 0.12, slideTo: 330 });
  },
  chainStep(order) {
    const f = scaleHz(392, [0, 2, 4, 5, 7, 9, 11], order * 2);
    tone(f, { type: "square", dur: 0.08, vol: 0.12 });
    tone(f * 2, { type: "triangle", dur: 0.12, vol: 0.18 });
  },
  chainDone(len) {
    [0, 4, 7, 12].slice(0, Math.max(3, len)).forEach((s, i) => tone(noteHz(523.25, s), { type: "triangle", dur: 0.3, vol: 0.2, delay: i * 0.06 }));
    hiss({ dur: 0.25, vol: 0.12, freq: 8000 });
  },
  wrong() {
    tone(180, { type: "square", dur: 0.12, vol: 0.12, slideTo: 140 });
  },
  crack() {
    hiss({ dur: 0.08, vol: 0.3, type: "bandpass", freq: 2500, q: 2 });
    tone(300, { type: "square", dur: 0.06, vol: 0.1, slideTo: 200 });
  },
  gustWarn() {
    hiss({ dur: 0.9, vol: 0.22, type: "bandpass", freq: 300, freqTo: 1800, q: 1.2 });
  },
  core() {
    tone(90, { type: "sine", dur: 0.18, vol: 0.5, slideTo: 45 });
    tone(1400, { type: "sawtooth", dur: 0.09, vol: 0.1, slideTo: 300 });
    hiss({ dur: 0.1, vol: 0.2, type: "bandpass", freq: 1800, q: 1 });
  },
  bossPhase() {
    tone(70, { type: "sawtooth", dur: 0.9, vol: 0.3, slideTo: 40 });
    hiss({ dur: 1.0, vol: 0.3, type: "lowpass", freq: 600, freqTo: 120 });
  },
  bossDown() {
    hiss({ dur: 1.4, vol: 0.5, type: "lowpass", freq: 3000, freqTo: 80 });
    tone(110, { type: "sine", dur: 1.0, vol: 0.5, slideTo: 30 });
    [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => tone(f, { type: "triangle", dur: 0.4, vol: 0.2, delay: 0.5 + i * 0.09 }));
  },
  bolt() {
    hiss({ dur: 0.25, vol: 0.2, type: "highpass", freq: 2500 });
  },
  combo(level) {
    const root = 392 * Math.pow(2, Math.min(level, 4) / 6);
    [0, 4, 7, 12].forEach((s, i) => tone(noteHz(root, s), { type: "sawtooth", dur: 0.22, vol: 0.09, delay: i * 0.035 }));
    tone(root * 2, { type: "sine", dur: 0.5, vol: 0.18, delay: 0.12 });
  },
  miss() {
    tone(220, { type: "sine", dur: 0.06, vol: 0.1, slideTo: 170 });
  },
  tick() {
    tone(660, { type: "square", dur: 0.07, vol: 0.1 });
  },
  go() {
    tone(990, { type: "square", dur: 0.2, vol: 0.13 });
    tone(1980, { type: "sine", dur: 0.25, vol: 0.12 });
  },
  heartbeat() {
    tone(70, { type: "sine", dur: 0.12, vol: 0.4 });
    tone(62, { type: "sine", dur: 0.14, vol: 0.3, delay: 0.16 });
  },
  wave() {
    tone(392, { type: "triangle", dur: 0.14, vol: 0.18 });
    tone(587, { type: "triangle", dur: 0.22, vol: 0.18, delay: 0.1 });
    hiss({ dur: 0.4, vol: 0.1, type: "bandpass", freq: 900, freqTo: 4000 });
  },
  end() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, { type: "triangle", dur: 0.25, vol: 0.2, delay: i * 0.11 }));
  },
  star(i) {
    const f = [1046.5, 1318.5, 1568][i] || 1568;
    tone(f, { type: "triangle", dur: 0.35, vol: 0.22 });
    tone(f * 1.5, { type: "sine", dur: 0.4, vol: 0.1, delay: 0.04 });
  },
  key() {
    tone(760, { type: "triangle", dur: 0.045, vol: 0.12 });
  },
  ui() {
    tone(520, { type: "triangle", dur: 0.06, vol: 0.12, slideTo: 700 });
  },
};

// ---------------------------------------------------------------- music

const MAJ = [0, 2, 4, 5, 7, 9, 11], MIN = [0, 2, 3, 5, 7, 8, 10], DOR = [0, 2, 3, 5, 7, 9, 10];
const LYD = [0, 2, 4, 6, 7, 9, 11], MIX = [0, 2, 4, 5, 7, 9, 10], HMIN = [0, 2, 3, 5, 7, 8, 11];

/**
 * Tracks: bpm, root Hz, scale, 4-chord loop (scale degrees), arp pattern,
 * instrument waves, drum feel. Original material, generated in code.
 */
export const TRACKS = {
  dawn: { bpm: 96, root: 220, scale: MAJ, prog: [0, 4, 5, 3], arp: [0, 2, 4, 2], lead: "triangle", bass: "sine", swing: 0, kick: 0.5, hat: 0.4 },
  breeze: { bpm: 108, root: 196, scale: LYD, prog: [0, 1, 0, 4], arp: [0, 4, 2, 4, 7, 4], lead: "sine", bass: "triangle", swing: 0.1, kick: 0.6, hat: 0.6 },
  chain: { bpm: 116, root: 261.63, scale: MAJ, prog: [0, 3, 4, 3], arp: [0, 1, 2, 3, 4, 3, 2, 1], lead: "square", bass: "triangle", swing: 0, kick: 0.8, hat: 0.5 },
  surge: { bpm: 124, root: 233.08, scale: MIX, prog: [0, 6, 3, 0], arp: [0, 4, 7, 4], lead: "sawtooth", bass: "sawtooth", swing: 0, kick: 1, hat: 0.8 },
  thunder: { bpm: 112, root: 174.61, scale: DOR, prog: [0, 0, 6, 3], arp: [0, 2, 4, 6], lead: "square", bass: "sawtooth", swing: 0.05, kick: 1, hat: 0.5 },
  parade: { bpm: 120, root: 207.65, scale: MIN, prog: [0, 5, 2, 6], arp: [0, 2, 4, 7, 4, 2], lead: "triangle", bass: "sine", swing: 0.2, kick: 0.6, hat: 0.7 },
  boss: { bpm: 140, root: 146.83, scale: HMIN, prog: [0, 5, 3, 4], arp: [0, 2, 4, 7, 6, 4], lead: "sawtooth", bass: "sawtooth", swing: 0, kick: 1, hat: 1 },
  challenge: { bpm: 122, root: 246.94, scale: MAJ, prog: [0, 5, 3, 4], arp: [0, 2, 4, 7], lead: "square", bass: "triangle", swing: 0, kick: 0.9, hat: 0.7 },
};

const music = { track: null, step: 0, nextAt: 0, timer: 0, intensity: 0, playing: false };

/** Start (or switch to) a track. Intensity 0..3 adds layers. */
export function playMusic(id, intensity = 0) {
  if (!ctx) return;
  const tr = TRACKS[id];
  if (!tr) return;
  music.track = tr;
  music.intensity = intensity;
  if (!music.playing) {
    music.playing = true;
    music.step = 0;
    music.nextAt = ctx.currentTime + 0.08;
    clearInterval(music.timer);
    music.timer = setInterval(schedule, 25);
  }
}

export function setMusicIntensity(n) {
  music.intensity = Math.max(0, Math.min(3, n));
}

export function stopMusic() {
  music.playing = false;
  clearInterval(music.timer);
  music.timer = 0;
}

export const isMusicPlaying = () => music.playing;

function schedule() {
  if (!ctx || !music.playing || ctx.state !== "running") return;
  const tr = music.track;
  const sixteenth = 60 / tr.bpm / 4;
  // never let a backgrounded tab pile up a burst of late notes
  if (music.nextAt < ctx.currentTime - 0.2) music.nextAt = ctx.currentTime + 0.05;
  while (music.nextAt < ctx.currentTime + 0.12) {
    playStep(tr, music.step, music.nextAt, sixteenth);
    music.step = (music.step + 1) % 64;
    const swing = music.step % 2 ? tr.swing * sixteenth : -tr.swing * sixteenth;
    music.nextAt += sixteenth + swing;
  }
}

function playStep(tr, s, at, len) {
  const bus = musicBus, lvl = music.intensity;
  const chord = tr.prog[Math.floor(s / 16) % tr.prog.length];
  const pos = s % 16;
  // bass
  if (pos === 0 || pos === 8 || (lvl >= 1 && (pos === 6 || pos === 14))) {
    const deg = pos === 14 ? chord + 4 : chord;
    tone(scaleHz(tr.root / 2, tr.scale, deg), { type: tr.bass, dur: len * 3, vol: 0.32, bus, at });
  }
  // arp (every 8th at rest, every 16th from intensity 2)
  if (pos % 2 === 0 || lvl >= 2) {
    const a = tr.arp[s % tr.arp.length];
    tone(scaleHz(tr.root, tr.scale, chord + a + 7), { type: tr.lead, dur: len * 1.6, vol: tr.lead === "sine" ? 0.14 : 0.07, bus, at });
  }
  // pad stab on the bar
  if (pos === 0) {
    for (const d of [0, 2, 4]) tone(scaleHz(tr.root, tr.scale, chord + d), { type: "sine", dur: len * 14, vol: 0.05, bus, at });
  }
  // drums
  if (tr.kick && (lvl >= 1 || tr.kick >= 1) && pos % 4 === 0) {
    tone(150, { type: "sine", dur: 0.14, vol: 0.45 * tr.kick, slideTo: 45, bus, at });
  }
  if (tr.hat && lvl >= 1 && pos % 2 === 1) hiss({ dur: 0.04, vol: 0.06 * tr.hat, freq: 7000, bus, at });
  if (lvl >= 2 && (pos === 4 || pos === 12)) hiss({ dur: 0.14, vol: 0.12, type: "bandpass", freq: 1800, q: 0.7, bus, at });
  // top melody line at full intensity
  if (lvl >= 3 && (pos === 0 || pos === 3 || pos === 6 || pos === 10)) {
    const m = [7, 9, 11, 9][(pos / 3) | 0] || 7;
    tone(scaleHz(tr.root, tr.scale, chord + m), { type: "triangle", dur: len * 2.5, vol: 0.1, bus, at });
  }
}
