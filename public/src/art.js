// Original procedural art. Everything is drawn with canvas primitives, and
// anything expensive (soft shadows, glows, gradients) is rendered ONCE into
// an offscreen sprite and then blitted with drawImage. No shadowBlur and no
// new gradients in the frame loop: that is what keeps mid-range Android at
// 60 fps.

import { corePos } from "./core/run.js";

// ---------------------------------------------------------------- palettes

export const SKIES = {
  attract: { stops: ["#08346a", "#137bd0", "#7cccff"], sun: "#fff8e0", sunA: 0.38, haze: 1, stars: 0, rain: 0 },
  dawn: { stops: ["#2b3f8f", "#e98aa8", "#ffd2a0"], sun: "#fff1c9", sunA: 0.55, haze: 0.85, stars: 0.15, rain: 0 },
  day: { stops: ["#0b4f8a", "#1d8fe0", "#8fd3ff"], sun: "#fffbe8", sunA: 0.4, haze: 0.8, stars: 0, rain: 0 },
  noon: { stops: ["#0a5bb0", "#2fa8f0", "#b8ecff"], sun: "#ffffff", sunA: 0.5, haze: 0.75, stars: 0, rain: 0 },
  sunset: { stops: ["#3a1f6b", "#d9576b", "#ffb36b"], sun: "#ffd27a", sunA: 0.6, haze: 0.6, stars: 0.1, rain: 0 },
  dusk: { stops: ["#141a40", "#3b3f80", "#7a6fb0"], sun: "#c9c4ff", sunA: 0.15, haze: 0.4, stars: 0.4, rain: 0.35 },
  night: { stops: ["#040816", "#0d1a45", "#26336e"], sun: "#e8f0ff", sunA: 0.22, haze: 0.25, stars: 1, rain: 0 },
  tempest: { stops: ["#0c0a22", "#26235e", "#4a4f8f"], sun: "#ff8fb0", sunA: 0.1, haze: 0.3, stars: 0.2, rain: 1 },
};

const memo = new Map();

function canvasOf(w, h) {
  const c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
  return /** @type {HTMLCanvasElement} */ (c);
}

function cached(key, make) {
  let v = memo.get(key);
  if (!v) {
    v = make();
    memo.set(key, v);
    if (memo.size > 400) memo.delete(memo.keys().next().value); // keep the cache bounded
  }
  return v;
}

/** Drop every cached sprite (after a DPR change). */
export function clearSprites() {
  memo.clear();
}

function skyStrip(key) {
  return cached("sky|" + key, () => {
    const c = canvasOf(2, 256), g = c.getContext("2d");
    const s = SKIES[key].stops;
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, s[0]);
    grad.addColorStop(0.55, s[1]);
    grad.addColorStop(1, s[2]);
    g.fillStyle = grad;
    g.fillRect(0, 0, 2, 256);
    return c;
  });
}

function glowSprite(color) {
  return cached("glow|" + color, () => {
    const c = canvasOf(128, 128), g = c.getContext("2d");
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, color);
    grad.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    return c;
  });
}

// ---------------------------------------------------------------- scenery

export function createScenery(rng) {
  const layers = [];
  for (let i = 0; i < 12; i++) {
    layers.push({ x: rng.next(), y: rng.range(0.1, 0.95), s: rng.range(0.5, 1.5), speed: rng.range(0.004, 0.02), depth: rng.range(0.25, 0.7) });
  }
  const stars = [];
  for (let i = 0; i < 70; i++) stars.push({ x: rng.next(), y: rng.next() * 0.8, s: rng.range(0.6, 2), tw: rng.range(0, 6.28) });
  const rain = [];
  for (let i = 0; i < 46; i++) rain.push({ x: rng.next(), y: rng.next(), v: rng.range(0.6, 1.1) });
  return { layers, stars, rain, flash: 0, flashColor: "220,230,255", key: "attract", prev: "attract", blend: 1, time: 0 };
}

export function setSky(scn, key) {
  if (!SKIES[key] || scn.key === key) return;
  scn.prev = scn.key;
  scn.key = key;
  scn.blend = 0;
}

export function flash(scn, alpha, rgb = "220,230,255") {
  scn.flash = Math.max(scn.flash, alpha);
  scn.flashColor = rgb;
}

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Background: sky, sun, stars, parallax clouds, rain, wind streaks.
 * @param {CanvasRenderingContext2D} g
 */
export function drawSky(g, w, h, scn, dt, windX = 0) {
  scn.time += dt;
  scn.blend = Math.min(1, scn.blend + dt / 1400);
  const A = SKIES[scn.prev], B = SKIES[scn.key], k = scn.blend;
  g.imageSmoothingEnabled = true;
  if (k < 1) g.drawImage(skyStrip(scn.prev), 0, 0, 2, 256, 0, 0, w, h);
  g.globalAlpha = k;
  g.drawImage(skyStrip(scn.key), 0, 0, 2, 256, 0, 0, w, h);

  const starA = lerp(A.stars, B.stars, k);
  if (starA > 0.02) {
    g.fillStyle = "#ffffff";
    for (const s of scn.stars) {
      g.globalAlpha = starA * (0.55 + 0.45 * Math.sin(scn.time / 700 + s.tw));
      g.fillRect(s.x * w, s.y * h, s.s, s.s);
    }
  }

  const sr = Math.max(w, h) * 0.42;
  g.globalAlpha = k;
  g.drawImage(glowSprite(B.sun), w * 0.8 - sr, h * 0.16 - sr, sr * 2, sr * 2);
  if (k < 1) {
    g.globalAlpha = 1 - k;
    g.drawImage(glowSprite(A.sun), w * 0.8 - sr, h * 0.16 - sr, sr * 2, sr * 2);
  }

  const haze = lerp(A.haze, B.haze, k);
  const puffImg = softPuff();
  const drift = windX * 0.00004;
  for (const c of scn.layers) {
    c.x += ((c.speed + drift * c.depth) * dt) / 1000;
    if (c.x > 1.3) c.x = -0.3;
    if (c.x < -0.3) c.x = 1.3;
    const size = Math.min(w, h) * 0.24 * c.s;
    g.globalAlpha = c.depth * haze * 0.85;
    g.drawImage(puffImg, c.x * w - size, c.y * h - size * 0.6, size * 2, size * 1.2);
  }

  const rainA = lerp(A.rain, B.rain, k);
  if (rainA > 0.02) {
    g.globalAlpha = 0.35 * rainA;
    g.strokeStyle = "#c8d4ff";
    g.lineWidth = 1.5;
    g.beginPath();
    const slant = 0.18 + windX * 0.0008;
    for (const d of scn.rain) {
      d.y += (d.v * dt) / 900;
      if (d.y > 1.05) d.y = -0.05;
      const x = ((d.x + d.y * slant) % 1.2) * w, y = d.y * h;
      g.moveTo(x, y);
      g.lineTo(x - slant * 30, y - 30);
    }
    g.stroke();
  }

  if (Math.abs(windX) > 30) {
    const a = Math.min(0.5, Math.abs(windX) / 500);
    g.globalAlpha = a;
    g.strokeStyle = "#ffffff";
    g.lineWidth = 2;
    g.beginPath();
    const t = scn.time / 1000;
    for (let i = 0; i < 14; i++) {
      const y = ((i * 0.137 + 0.05) % 1) * h;
      const len = 40 + (i % 4) * 30;
      const x = (((i * 0.31 + t * Math.sign(windX) * (0.6 + (i % 3) * 0.3)) % 1) + 1) % 1 * (w + 200) - 100;
      g.moveTo(x, y);
      g.lineTo(x - Math.sign(windX) * len, y);
    }
    g.stroke();
  }
  g.globalAlpha = 1;
}

export function drawFlash(g, w, h, scn, dt) {
  if (scn.flash <= 0) return;
  g.fillStyle = `rgba(${scn.flashColor},${scn.flash.toFixed(3)})`;
  g.fillRect(0, 0, w, h);
  scn.flash = Math.max(0, scn.flash - dt / 380);
}

// ---------------------------------------------------------------- shapes

const BUMPS = [[-0.55, 0.15, 0.55], [0, -0.2, 0.75], [0.55, 0.1, 0.6], [-0.25, 0.3, 0.55], [0.3, 0.32, 0.55]];

/** A puffy cloud path made of overlapping circles (caller fills). */
function puffPath(g, x, y, r) {
  g.beginPath();
  for (let i = 0; i < BUMPS.length; i++) {
    const [bx, by, br] = BUMPS[i];
    const wob = 1 + 0.06 * Math.sin(i * 1.7);
    g.moveTo(x + bx * r + br * r * wob, y + by * r);
    g.arc(x + bx * r, y + by * r, br * r * wob, 0, Math.PI * 2);
  }
}

function softPuff() {
  return cached("softpuff", () => {
    const c = canvasOf(256, 154), g = c.getContext("2d");
    g.shadowColor = "rgba(255,255,255,0.9)";
    g.shadowBlur = 22;
    g.fillStyle = "rgba(255,255,255,0.75)";
    puffPath(g, 128, 82, 72);
    g.fill();
    return c;
  });
}

const STYLE = {
  cloud: { fill: "#ffffff", glow: "rgba(0,40,90,0.35)", blur: 14, dy: 0.06, shade: "#d7ecff" },
  gold: { fill: "#ffd75e", glow: "rgba(255,210,80,0.95)", blur: 26, dy: 0, shade: "#f2b630" },
  storm: { fill: "#4d3f7d", glow: "rgba(255,60,100,0.9)", blur: 20, dy: 0, shade: "#352a5c" },
  chain: { fill: "#d9fbff", glow: "rgba(70,230,255,0.9)", blur: 20, dy: 0, shade: "#9ae8f5" },
  armored: { fill: "#9fb3cc", glow: "rgba(20,30,60,0.5)", blur: 14, dy: 0.06, shade: "#6f86a6" },
  swarm: { fill: "#ffc4f0", glow: "rgba(255,120,220,0.95)", blur: 18, dy: 0, shade: "#ff8fdc" },
};

/**
 * Pre-rendered target sprite at radius r (CSS px) and device pixel ratio.
 * Returns {img, size} where size is the CSS-px box to draw it in.
 */
function targetSprite(kind, r, dpr, variant = "") {
  const R = Math.max(8, Math.round(r / 4) * 4); // bucket sizes: fewer sprites
  return cached(`t|${kind}|${variant}|${R}|${dpr}`, () => {
    const size = Math.ceil(R * 3);
    const c = canvasOf(Math.ceil(size * dpr), Math.ceil(size * dpr)), g = c.getContext("2d");
    g.scale(dpr, dpr);
    const cx = size / 2, cy = size / 2;
    if (kind === "power") drawBubble(g, cx, cy, R, variant);
    else if (kind === "core") drawCore(g, cx, cy, R);
    else drawPuffSprite(g, cx, cy, R, kind);
    return { img: c, size, R };
  });
}

function drawPuffSprite(g, cx, cy, R, kind) {
  const st = STYLE[kind] || STYLE.cloud;
  g.save();
  g.shadowColor = st.glow;
  g.shadowBlur = st.blur;
  g.shadowOffsetY = st.dy * R;
  g.fillStyle = st.fill;
  puffPath(g, cx, cy, R * 0.9);
  g.fill();
  g.restore();
  // lower shading for volume
  g.save();
  puffPath(g, cx, cy, R * 0.9);
  g.clip();
  g.fillStyle = st.shade;
  g.globalAlpha = 0.55;
  g.beginPath();
  g.ellipse(cx, cy + R * 0.75, R * 1.3, R * 0.55, 0, 0, Math.PI * 2);
  g.fill();
  g.globalAlpha = 0.5;
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.ellipse(cx - R * 0.25, cy - R * 0.35, R * 0.45, R * 0.22, -0.3, 0, Math.PI * 2);
  g.fill();
  g.restore();

  if (kind === "cloud" || kind === "chain" || kind === "swarm") face(g, cx, cy, R, kind === "chain" ? "#11707f" : kind === "swarm" ? "#8a2f78" : "#1b5fa8");
  if (kind === "gold") {
    face(g, cx, cy, R, "#8a5a00");
  }
  if (kind === "storm") {
    bolt(g, cx, cy + R * 0.12, R * 0.6);
    g.fillStyle = "#ff8fb0";
    g.beginPath();
    g.moveTo(cx - R * 0.42, cy - R * 0.2);
    g.lineTo(cx - R * 0.15, cy - R * 0.08);
    g.lineTo(cx - R * 0.42, cy - R * 0.02);
    g.moveTo(cx + R * 0.42, cy - R * 0.2);
    g.lineTo(cx + R * 0.15, cy - R * 0.08);
    g.lineTo(cx + R * 0.42, cy - R * 0.02);
    g.fill();
  }
  if (kind === "armored") {
    g.strokeStyle = "#e9f2ff";
    g.lineWidth = Math.max(2, R * 0.07);
    g.beginPath();
    g.arc(cx, cy, R * 0.55, Math.PI * 1.1, Math.PI * 1.9);
    g.stroke();
    g.fillStyle = "#2d3e5c";
    g.fillRect(cx - R * 0.32, cy - R * 0.02, R * 0.16, R * 0.1);
    g.fillRect(cx + R * 0.16, cy - R * 0.02, R * 0.16, R * 0.1);
  }
}

function face(g, cx, cy, R, color) {
  g.fillStyle = color;
  g.beginPath();
  g.arc(cx - R * 0.2, cy, R * 0.065, 0, Math.PI * 2);
  g.arc(cx + R * 0.2, cy, R * 0.065, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = color;
  g.lineWidth = Math.max(1.5, R * 0.045);
  g.lineCap = "round";
  g.beginPath();
  g.arc(cx, cy + R * 0.1, R * 0.12, 0.2 * Math.PI, 0.8 * Math.PI);
  g.stroke();
  g.fillStyle = "rgba(255,120,150,0.45)";
  g.beginPath();
  g.arc(cx - R * 0.34, cy + R * 0.12, R * 0.08, 0, Math.PI * 2);
  g.arc(cx + R * 0.34, cy + R * 0.12, R * 0.08, 0, Math.PI * 2);
  g.fill();
}

function bolt(g, x, y, s) {
  g.fillStyle = "#ffe066";
  g.beginPath();
  g.moveTo(x + s * 0.1, y - s * 0.7);
  g.lineTo(x - s * 0.35, y + s * 0.1);
  g.lineTo(x - s * 0.02, y + s * 0.1);
  g.lineTo(x - s * 0.15, y + s * 0.75);
  g.lineTo(x + s * 0.38, y - s * 0.12);
  g.lineTo(x + s * 0.05, y - s * 0.12);
  g.closePath();
  g.fill();
}

const POWER_COLORS = { slow: "#7ee8ff", magnet: "#ff7ad9", shield: "#8cff9e" };

function drawBubble(g, cx, cy, R, power) {
  const col = POWER_COLORS[power] || "#ffffff";
  g.save();
  g.shadowColor = col;
  g.shadowBlur = R * 0.6;
  const grad = g.createRadialGradient(cx - R * 0.3, cy - R * 0.35, R * 0.1, cx, cy, R);
  grad.addColorStop(0, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.35, col);
  grad.addColorStop(1, "rgba(20,40,90,0.85)");
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cy, R * 0.92, 0, Math.PI * 2);
  g.fill();
  g.restore();
  g.lineWidth = Math.max(2, R * 0.08);
  g.strokeStyle = "rgba(255,255,255,0.85)";
  g.beginPath();
  g.arc(cx, cy, R * 0.92, 0, Math.PI * 2);
  g.stroke();
  powerIcon(g, cx, cy, R * 0.5, power, "#0b2350");
}

/** Small vector icon for a power (also used by the HUD chips). */
export function powerIcon(g, cx, cy, s, power, color) {
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = Math.max(2, s * 0.16);
  g.lineJoin = "round";
  g.lineCap = "round";
  g.beginPath();
  if (power === "slow") { // hourglass
    g.moveTo(cx - s * 0.6, cy - s * 0.8);
    g.lineTo(cx + s * 0.6, cy - s * 0.8);
    g.lineTo(cx - s * 0.6, cy + s * 0.8);
    g.lineTo(cx + s * 0.6, cy + s * 0.8);
    g.closePath();
    g.stroke();
  } else if (power === "magnet") { // horseshoe
    g.arc(cx, cy, s * 0.55, Math.PI, 0, true);
    g.moveTo(cx - s * 0.55, cy);
    g.lineTo(cx - s * 0.55, cy - s * 0.7);
    g.moveTo(cx + s * 0.55, cy);
    g.lineTo(cx + s * 0.55, cy - s * 0.7);
    g.lineWidth = Math.max(3, s * 0.3);
    g.stroke();
  } else { // shield
    g.moveTo(cx, cy - s * 0.85);
    g.lineTo(cx + s * 0.7, cy - s * 0.5);
    g.quadraticCurveTo(cx + s * 0.6, cy + s * 0.5, cx, cy + s * 0.9);
    g.quadraticCurveTo(cx - s * 0.6, cy + s * 0.5, cx - s * 0.7, cy - s * 0.5);
    g.closePath();
    g.fill();
  }
}

function drawCore(g, cx, cy, R) {
  g.save();
  g.shadowColor = "rgba(255,230,120,1)";
  g.shadowBlur = R * 0.8;
  const grad = g.createRadialGradient(cx, cy, 0, cx, cy, R);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.45, "#ffe26b");
  grad.addColorStop(1, "rgba(255,120,60,0.9)");
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cy, R * 0.8, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function bossSprite(R, dpr, phase) {
  const Rb = Math.round(R / 8) * 8;
  return cached(`boss|${Rb}|${dpr}|${phase}`, () => {
    const size = Math.ceil(Rb * 3);
    const c = canvasOf(Math.ceil(size * dpr), Math.ceil(size * dpr)), g = c.getContext("2d");
    g.scale(dpr, dpr);
    const cx = size / 2, cy = size / 2;
    const body = ["#3d3170", "#4a2a6e", "#5a1f4f"][phase - 1];
    g.save();
    g.shadowColor = ["rgba(140,100,255,0.9)", "rgba(220,80,200,0.9)", "rgba(255,60,90,1)"][phase - 1];
    g.shadowBlur = Rb * 0.35;
    g.fillStyle = body;
    g.beginPath();
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const rr = Rb * (0.42 + 0.08 * Math.sin(i * 2.3));
      const x = cx + Math.cos(a) * Rb * 0.62, y = cy + Math.sin(a) * Rb * 0.42;
      g.moveTo(x + rr, y);
      g.arc(x, y, rr, 0, Math.PI * 2);
    }
    g.moveTo(cx + Rb * 0.7, cy);
    g.arc(cx, cy, Rb * 0.7, 0, Math.PI * 2);
    g.fill();
    g.restore();
    g.fillStyle = "rgba(0,0,0,0.25)";
    g.beginPath();
    g.ellipse(cx, cy + Rb * 0.45, Rb * 0.9, Rb * 0.3, 0, 0, Math.PI * 2);
    g.fill();
    return { img: c, size, R: Rb };
  });
}

// ---------------------------------------------------------------- targets

const DASH = [6, 8];
const TAU = Math.PI * 2;

function easeOutBack(t) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

/**
 * Draw every target of a run, plus chain links, boss and the gust arrow.
 * @param {CanvasRenderingContext2D} g
 */
export function drawRun(g, run, dpr, timeMs) {
  const sc = run.bounds.scale;
  // chain links first (under the clouds)
  g.lineWidth = Math.max(2, 3 * sc);
  g.strokeStyle = "rgba(160,245,255,0.7)";
  g.setLineDash(DASH);
  for (const t of run.targets) {
    if (t.kind !== "chain" || t.order === 0) continue;
    const c = run.chains[t.group];
    if (!c || c.broken) continue;
    for (const o of run.targets) {
      if (o.group === t.group && o.order === t.order - 1) {
        g.beginPath();
        g.moveTo(o.x, o.y);
        g.lineTo(t.x, t.y);
        g.stroke();
        break;
      }
    }
  }
  g.setLineDash([]);

  if (run.boss) drawBoss(g, run, dpr, timeMs);

  for (const t of run.targets) drawTarget(g, run, t, dpr, timeMs, sc);
}

function drawTarget(g, run, t, dpr, timeMs, sc) {
  const pop = Math.min(1, t.age / 140);
  const scaleIn = 0.55 + 0.45 * easeOutBack(pop);
  const left = Math.max(0, 1 - t.age / t.life);
  const squash = 1 + 0.05 * Math.sin(timeMs / 180 + t.id);
  let x = t.x;
  const y = t.y + (t.kind === "swarm" ? 0 : Math.sin((timeMs + t.id * 300) / 260) * 3 * sc);
  const since = run.elapsed - t.wrongAt;
  if (since < 300) x += Math.sin(since / 18) * 8 * sc * (1 - since / 300);
  const r = t.r * scaleIn;

  // fading out in the last 20% of life
  const fade = left < 0.2 ? 0.45 + 0.55 * (left / 0.2) : 1;
  if (t.kind !== "swarm") {
    g.lineWidth = Math.max(3, 4.5 * sc);
    g.globalAlpha = 0.35 * fade;
    g.strokeStyle = t.kind === "storm" ? "#ff5a78" : "#ffffff";
    g.beginPath();
    g.arc(x, y, r * 1.18, 0, TAU);
    g.stroke();
    g.globalAlpha = fade;
    g.strokeStyle = t.kind === "gold" ? "#ffd75e" : t.kind === "storm" ? "#ff5a78" : t.kind === "chain" ? "#7ff1ff" : t.kind === "power" ? POWER_COLORS[t.power] : left < 0.3 ? "#ffb347" : "#ffffff";
    g.beginPath();
    g.arc(x, y, r * 1.18, -Math.PI / 2, -Math.PI / 2 + TAU * left);
    g.stroke();
  }
  g.globalAlpha = fade;
  const spr = targetSprite(t.kind, t.r, dpr, t.kind === "power" ? t.power : "");
  const k = r / spr.R;
  const sw = spr.size * k * squash, sh = spr.size * k / squash;
  g.drawImage(spr.img, x - sw / 2, y - sh / 2, sw, sh);

  if (t.kind === "chain") {
    const c = run.chains[t.group];
    const next = c && !c.broken && c.next === t.order;
    g.fillStyle = next ? "#0b3f66" : "rgba(11,63,102,0.55)";
    g.font = `900 ${Math.round(r * 0.62)}px system-ui, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(t.order + 1), x, y - r * 0.32);
    if (next) {
      g.strokeStyle = "#ffffff";
      g.lineWidth = 2;
      g.globalAlpha = 0.5 + 0.5 * Math.sin(timeMs / 120);
      g.beginPath();
      g.arc(x, y, r * 1.38, 0, TAU);
      g.stroke();
    }
  } else if (t.kind === "armored" && t.hp < t.maxHp) {
    g.strokeStyle = "#1b2740";
    g.lineWidth = Math.max(2, r * 0.06);
    g.beginPath();
    g.moveTo(x - r * 0.1, y - r * 0.6);
    g.lineTo(x + r * 0.05, y - r * 0.2);
    g.lineTo(x - r * 0.15, y + r * 0.1);
    if (t.hp < t.maxHp - 1) {
      g.moveTo(x + r * 0.4, y - r * 0.4);
      g.lineTo(x + r * 0.2, y);
      g.lineTo(x + r * 0.45, y + r * 0.3);
    }
    g.stroke();
  } else if (t.kind === "gold") {
    sparkle(g, x + r * 0.55, y - r * 0.55, r * 0.22, timeMs);
    sparkle(g, x - r * 0.6, y - r * 0.2, r * 0.14, timeMs + 400);
  }
  g.globalAlpha = 1;
}

function sparkle(g, x, y, s, now) {
  const k = 0.6 + 0.4 * Math.sin(now / 120);
  g.fillStyle = "#fffbe0";
  g.beginPath();
  g.moveTo(x, y - s * k);
  g.lineTo(x + s * 0.25, y);
  g.lineTo(x, y + s * k);
  g.lineTo(x - s * 0.25, y);
  g.closePath();
  g.fill();
}

function drawBoss(g, run, dpr, timeMs) {
  const boss = run.boss;
  if (boss.down && run.elapsed > run.endAt) return;
  const downK = boss.down ? Math.max(0, (run.endAt - run.elapsed) / 1600) : 1;
  const shake = boss.hurt > 0 ? Math.sin(timeMs / 15) * 6 : 0;
  const x = boss.x + shake, y = boss.y + Math.sin(timeMs / 500) * 6;
  const spr = bossSprite(boss.r, dpr, boss.phase);
  const s = spr.size * (boss.r / spr.R) * (0.6 + 0.4 * downK);
  g.globalAlpha = downK;
  g.drawImage(spr.img, x - s / 2, y - s / 2, s, s);
  // eyes
  g.fillStyle = boss.hurt > 0 ? "#ffffff" : boss.phase === 3 ? "#ff4d6d" : "#ffe066";
  const ex = boss.r * 0.28, ey = y - boss.r * 0.12, er = Math.max(5, boss.r * 0.09);
  g.beginPath();
  g.moveTo(x - ex - er, ey - er * 0.6);
  g.lineTo(x - ex + er, ey + er * 0.2);
  g.lineTo(x - ex - er * 0.6, ey + er * 0.6);
  g.closePath();
  g.moveTo(x + ex + er, ey - er * 0.6);
  g.lineTo(x + ex - er, ey + er * 0.2);
  g.lineTo(x + ex + er * 0.6, ey + er * 0.6);
  g.closePath();
  g.fill();
  if (!boss.down) {
    for (let i = 0; i < boss.cores.length; i++) {
      const c = boss.cores[i];
      if (!c.live) continue;
      const p = corePos(boss, i);
      const ready = run.elapsed >= c.readyAt;
      const pulse = 1 + 0.12 * Math.sin(timeMs / 90 + i);
      const cs = targetSprite("core", p.r, dpr);
      const k = (p.r / cs.R) * (ready ? pulse : 0.6);
      g.globalAlpha = ready ? 1 : 0.35;
      g.drawImage(cs.img, p.x - (cs.size * k) / 2, p.y - (cs.size * k) / 2, cs.size * k, cs.size * k);
    }
  }
  g.globalAlpha = 1;
}

/** Big translucent arrow on the side the wind will blow toward. */
export function drawGustArrow(g, w, h, dir, alpha, sc) {
  if (alpha <= 0.01) return;
  const s = 70 * sc;
  const x = dir > 0 ? w - s * 1.4 : s * 1.4, y = h * 0.55;
  g.globalAlpha = alpha;
  g.fillStyle = "#ffffff";
  g.beginPath();
  g.moveTo(x + dir * s, y);
  g.lineTo(x, y - s * 0.7);
  g.lineTo(x, y - s * 0.28);
  g.lineTo(x - dir * s, y - s * 0.28);
  g.lineTo(x - dir * s, y + s * 0.28);
  g.lineTo(x, y + s * 0.28);
  g.lineTo(x, y + s * 0.7);
  g.closePath();
  g.fill();
  g.globalAlpha = 1;
}

/** Warm the sprite cache so the first frames of a run never stutter. */
export function prewarm(dpr, scale) {
  for (const kind of ["cloud", "gold", "storm", "chain", "armored", "swarm"]) {
    for (const r of [28, 40, 48, 56, 64]) targetSprite(kind, r * scale, dpr);
  }
  for (const p of ["slow", "magnet", "shield"]) targetSprite("power", 42 * scale, dpr, p);
}
