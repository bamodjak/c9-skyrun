// Juice: pooled particles (puffs, sparks, rings, confetti), pooled floating
// score text, and trauma-based screen shake. Every pool is allocated once
// at boot, so sustained booth play never grows memory or triggers GC.

const DOT = 0, SPARK = 1, RING = 2, CONFETTI = 3;
const N_PARTS = 420, N_TEXTS = 40;
const TAU = Math.PI * 2;

export function createFx() {
  const parts = [];
  for (let i = 0; i < N_PARTS; i++) parts.push({ live: false, type: DOT, x: 0, y: 0, vx: 0, vy: 0, g: 0, life: 0, max: 1, r: 1, rot: 0, vr: 0, color: "#fff" });
  const texts = [];
  for (let i = 0; i < N_TEXTS; i++) texts.push({ live: false, x: 0, y: 0, text: "", color: "#fff", life: 0, max: 1, size: 1 });
  return { parts, texts, cursor: 0, tcursor: 0, trauma: 0, sx: 0, sy: 0, density: 1, reduced: false };
}

// ring buffer: the oldest particle is recycled when the pool is full
function next(fx) {
  const p = fx.parts[fx.cursor];
  fx.cursor = (fx.cursor + 1) % N_PARTS;
  p.live = true;
  p.life = 0;
  p.rot = 0;
  p.vr = 0;
  return p;
}

/** Cloud-puff burst plus sparks. */
export function burst(fx, x, y, color, count, scale, power = 1) {
  const n = Math.max(2, Math.round(count * fx.density));
  for (let i = 0; i < n; i++) {
    const p = next(fx);
    const a = Math.random() * TAU;
    const sp = (90 + Math.random() * 320 * power) * scale;
    p.type = i % 3 === 0 ? SPARK : DOT;
    p.x = x;
    p.y = y;
    p.vx = Math.cos(a) * sp;
    p.vy = Math.sin(a) * sp - 60 * scale;
    p.g = (p.type === SPARK ? 300 : 520) * scale;
    p.max = 380 + Math.random() * 420;
    p.r = (p.type === SPARK ? 2 + Math.random() * 2 : 4 + Math.random() * 7) * scale;
    p.color = color;
  }
}

/** Expanding shock ring. */
export function ring(fx, x, y, color, radius, scale, ms = 420) {
  const p = next(fx);
  p.type = RING;
  p.x = x;
  p.y = y;
  p.vx = p.vy = p.g = 0;
  p.max = ms;
  p.r = radius * scale;
  p.color = color;
}

const CONFETTI_COLORS = ["#ffd75e", "#7ff1ff", "#ff7ad9", "#8cff9e", "#ffffff", "#ff9f5e"];

/** Confetti shower from the top edge (stars, records, boss down). */
export function confetti(fx, w, count, scale) {
  const n = Math.round(count * fx.density);
  for (let i = 0; i < n; i++) {
    const p = next(fx);
    p.type = CONFETTI;
    p.x = Math.random() * w;
    p.y = -10 - Math.random() * 80;
    p.vx = (Math.random() - 0.5) * 160 * scale;
    p.vy = (120 + Math.random() * 220) * scale;
    p.g = 160 * scale;
    p.max = 1800 + Math.random() * 1200;
    p.r = (5 + Math.random() * 5) * scale;
    p.rot = Math.random() * TAU;
    p.vr = (Math.random() - 0.5) * 12;
    p.color = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
  }
}

export function floatText(fx, x, y, text, color, size = 1) {
  const t = fx.texts[fx.tcursor];
  fx.tcursor = (fx.tcursor + 1) % N_TEXTS;
  t.live = true;
  t.x = x;
  t.y = y;
  t.text = text;
  t.color = color;
  t.life = 0;
  t.max = 850;
  t.size = size;
}

/** Add screen shake (0..1). Shake grows with trauma squared, so small hits stay subtle. */
export function shake(fx, amount) {
  if (fx.reduced) return;
  fx.trauma = Math.min(1, fx.trauma + amount);
}

/** Advance shake; returns the offset to translate the world by. */
export function updateShake(fx, dt, scale) {
  if (fx.trauma <= 0) {
    fx.sx = fx.sy = 0;
    return fx;
  }
  fx.trauma = Math.max(0, fx.trauma - dt / 700);
  const s = fx.trauma * fx.trauma * 22 * scale;
  const t = performance.now();
  fx.sx = s * Math.sin(t / 23.7) * Math.cos(t / 41.3);
  fx.sy = s * Math.cos(t / 29.1) * Math.sin(t / 37.9);
  return fx;
}

/** @param {CanvasRenderingContext2D} g */
export function drawFx(g, fx, dt, scale) {
  const sec = dt / 1000;
  for (let i = 0; i < N_PARTS; i++) {
    const p = fx.parts[i];
    if (!p.live) continue;
    p.life += dt;
    if (p.life >= p.max) {
      p.live = false;
      continue;
    }
    const k = p.life / p.max;
    if (p.type === RING) {
      g.globalAlpha = 1 - k;
      g.strokeStyle = p.color;
      g.lineWidth = Math.max(1, 6 * scale * (1 - k));
      g.beginPath();
      g.arc(p.x, p.y, p.r * (0.3 + 1.2 * k), 0, TAU);
      g.stroke();
      continue;
    }
    p.vy += p.g * sec;
    p.x += p.vx * sec;
    p.y += p.vy * sec;
    g.fillStyle = p.color;
    if (p.type === CONFETTI) {
      p.rot += p.vr * sec;
      g.globalAlpha = k > 0.8 ? (1 - k) * 5 : 1;
      const w = p.r * Math.abs(Math.cos(p.rot));
      g.fillRect(p.x - w / 2, p.y - p.r * 0.3, w, p.r * 0.6);
    } else if (p.type === SPARK) {
      g.globalAlpha = 1 - k;
      g.strokeStyle = p.color;
      g.lineWidth = p.r;
      g.beginPath();
      g.moveTo(p.x, p.y);
      g.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
      g.stroke();
    } else {
      g.globalAlpha = 1 - k;
      g.beginPath();
      g.arc(p.x, p.y, p.r * (1 - k * 0.5), 0, TAU);
      g.fill();
    }
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.lineJoin = "round";
  for (let i = 0; i < N_TEXTS; i++) {
    const t = fx.texts[i];
    if (!t.live) continue;
    t.life += dt;
    if (t.life >= t.max) {
      t.live = false;
      continue;
    }
    const k = t.life / t.max;
    const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.6 : 1.2 - Math.min(0.2, (k - 0.15) * 0.6);
    const px = Math.round(28 * scale * t.size * pop);
    g.font = `900 ${px}px system-ui, -apple-system, "Segoe UI", sans-serif`;
    g.globalAlpha = k > 0.6 ? (1 - k) / 0.4 : 1;
    const y = t.y - k * 70 * scale;
    g.lineWidth = Math.max(3, px * 0.16);
    g.strokeStyle = "rgba(6,22,60,0.75)";
    g.strokeText(t.text, t.x, y);
    g.fillStyle = t.color;
    g.fillText(t.text, t.x, y);
  }
  g.globalAlpha = 1;
}

export function clearFx(fx) {
  for (const p of fx.parts) p.live = false;
  for (const t of fx.texts) t.live = false;
  fx.trauma = 0;
}

export function liveCount(fx) {
  let n = 0;
  for (const p of fx.parts) if (p.live) n++;
  return n;
}
