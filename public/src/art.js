// Original procedural art: sky, drifting background clouds, target clouds,
// particles. Everything is drawn with canvas primitives.

const SKIES = {
  liftoff: ["#0b4f8a", "#1d8fe0", "#8fd3ff"],
  jetstream: ["#0a2f6b", "#1468c8", "#5cc2ff"],
  storm: ["#120f2e", "#2b2a6e", "#4a6fb0"],
  attract: ["#08346a", "#137bd0", "#7cccff"],
};

export function createScenery(rng) {
  const layers = [];
  for (let i = 0; i < 14; i++) {
    layers.push({
      x: rng.next(), y: rng.range(0.08, 0.95), s: rng.range(0.5, 1.6),
      speed: rng.range(0.004, 0.018), depth: rng.range(0.15, 0.5),
      seed: Math.floor(rng.next() * 1000),
    });
  }
  return { layers, flash: 0, skyKey: "attract", blend: 1, prevKey: "attract" };
}

export function setSky(scn, key) {
  if (scn.skyKey === key) return;
  scn.prevKey = scn.skyKey;
  scn.skyKey = key;
  scn.blend = 0;
}

function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = s => [(s >> 16) & 255, (s >> 8) & 255, s & 255];
  const [r1, g1, b1] = ch(pa), [r2, g2, b2] = ch(pb);
  const m = (x, y) => Math.round(x + (y - x) * t);
  return `rgb(${m(r1, r2)},${m(g1, g2)},${m(b1, b2)})`;
}

export function drawSky(g, w, h, scn, dt) {
  scn.blend = Math.min(1, scn.blend + dt / 1500);
  const A = SKIES[scn.prevKey], B = SKIES[scn.skyKey];
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, mix(A[0], B[0], scn.blend));
  grad.addColorStop(0.55, mix(A[1], B[1], scn.blend));
  grad.addColorStop(1, mix(A[2], B[2], scn.blend));
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  // sun glow
  const sx = w * 0.82, sy = h * 0.18, sr = Math.max(w, h) * 0.35;
  const sun = g.createRadialGradient(sx, sy, 0, sx, sy, sr);
  const sunA = scn.skyKey === "storm" ? 0.08 : 0.35;
  sun.addColorStop(0, `rgba(255,255,240,${sunA})`);
  sun.addColorStop(1, "rgba(255,255,240,0)");
  g.fillStyle = sun;
  g.fillRect(0, 0, w, h);

  for (const c of scn.layers) {
    c.x += (c.speed * dt) / 1000;
    if (c.x > 1.25) c.x = -0.25;
    const size = Math.min(w, h) * 0.085 * c.s;
    puff(g, c.x * w, c.y * h, size, `rgba(255,255,255,${c.depth * (scn.skyKey === "storm" ? 0.35 : scn.skyKey === "attract" ? 1 : 0.6)})`, c.seed);
  }

  if (scn.flash > 0) {
    g.fillStyle = `rgba(220,230,255,${scn.flash})`;
    g.fillRect(0, 0, w, h);
    scn.flash = Math.max(0, scn.flash - dt / 400);
  }
}

/** A puffy cloud made of overlapping circles. */
export function puff(g, x, y, r, fill, seed = 0) {
  const bumps = [
    [-0.55, 0.15, 0.55], [0, -0.2, 0.75], [0.55, 0.1, 0.6],
    [-0.25, 0.3, 0.55], [0.3, 0.32, 0.55],
  ];
  g.fillStyle = fill;
  g.beginPath();
  for (let i = 0; i < bumps.length; i++) {
    const [bx, by, br] = bumps[i];
    const wob = 1 + 0.08 * Math.sin(seed + i * 1.7);
    g.moveTo(x + bx * r + br * r * wob, y + by * r);
    g.arc(x + bx * r, y + by * r, br * r * wob, 0, Math.PI * 2);
  }
  g.fill();
}

export function drawTarget(g, t, now, scale) {
  const age = now - t.born;
  const left = Math.max(0, 1 - age / t.life);
  const pop = Math.min(1, age / 120);
  const r = t.r * (0.6 + 0.4 * easeOutBack(pop));
  const bob = Math.sin((now + t.id * 300) / 260) * 3 * scale;
  const x = t.x, y = t.y + bob;

  // timer ring
  g.lineWidth = Math.max(3, 5 * scale);
  g.strokeStyle = t.kind === "storm" ? "rgba(255,90,120,0.55)" : "rgba(255,255,255,0.35)";
  g.beginPath();
  g.arc(x, y, r * 1.18, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = t.kind === "gold" ? "#ffd75e" : t.kind === "storm" ? "#ff5a78" : "#ffffff";
  g.beginPath();
  g.arc(x, y, r * 1.18, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * left);
  g.stroke();

  if (t.kind === "storm") {
    g.save();
    g.shadowColor = "rgba(255,60,100,0.85)";
    g.shadowBlur = 18 * scale;
    puff(g, x, y, r * 0.9, "#4d3f7d", t.id);
    g.restore();
    bolt(g, x, y + r * 0.1, r * 0.55);
  } else if (t.kind === "gold") {
    g.save();
    g.shadowColor = "rgba(255,210,80,0.9)";
    g.shadowBlur = 26 * scale;
    puff(g, x, y, r * 0.9, "#ffd75e", t.id);
    g.restore();
    sparkle(g, x + r * 0.55, y - r * 0.55, r * 0.22, now);
    sparkle(g, x - r * 0.6, y - r * 0.2, r * 0.14, now + 400);
  } else {
    g.save();
    g.shadowColor = "rgba(0,40,90,0.35)";
    g.shadowBlur = 14 * scale;
    g.shadowOffsetY = 4 * scale;
    puff(g, x, y, r * 0.9, "#ffffff", t.id);
    g.restore();
    // little face so fans read "tap me"
    g.fillStyle = "#1b5fa8";
    g.beginPath();
    g.arc(x - r * 0.2, y, r * 0.06, 0, Math.PI * 2);
    g.arc(x + r * 0.2, y, r * 0.06, 0, Math.PI * 2);
    g.fill();
  }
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

function easeOutBack(t) {
  const c1 = 1.70158, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

// ---------- particles (fixed-size pool, so sustained play never grows memory)

const POOL = 260;

export function createParticles() {
  const items = Array.from({ length: POOL }, () => ({ live: false, x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, r: 1, color: "#fff" }));
  return { items, texts: [] };
}

export function burst(ps, x, y, color, count, scale) {
  let made = 0;
  for (const p of ps.items) {
    if (p.live) continue;
    const a = Math.random() * Math.PI * 2;
    const sp = (120 + Math.random() * 360) * scale;
    Object.assign(p, {
      live: true,
      x,
      y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - 80 * scale,
      life: 0,
      max: 420 + Math.random() * 380,
      r: (3 + Math.random() * 6) * scale,
      color
    });
    if (++made >= count) break;
  }
}

export function floatText(ps, x, y, text, color) {
  if (ps.texts.length > 24) ps.texts.shift();
  ps.texts.push({ x, y, text, color, life: 0, max: 800 });
}

export function drawParticles(g, ps, dt, scale) {
  for (const p of ps.items) {
    if (!p.live) continue;
    p.life += dt;
    if (p.life >= p.max) {
      p.live = false;
      continue;
    }
    p.vy += 600 * scale * dt / 1000;
    p.x += p.vx * dt / 1000;
    p.y += p.vy * dt / 1000;
    g.globalAlpha = 1 - p.life / p.max;
    g.fillStyle = p.color;
    g.beginPath();
    g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  g.textAlign = "center";
  g.font = `800 ${Math.round(30 * scale)}px system-ui, -apple-system, Segoe UI, sans-serif`;
  for (let i = ps.texts.length - 1; i >= 0; i--) {
    const t = ps.texts[i];
    t.life += dt;
    if (t.life >= t.max) {
      ps.texts.splice(i, 1);
      continue;
    }
    const k = t.life / t.max;
    g.globalAlpha = 1 - k;
    g.fillStyle = t.color;
    g.fillText(t.text, t.x, t.y - k * 60 * scale);
  }
  g.globalAlpha = 1;
}

export function clearParticles(ps) {
  for (const p of ps.items) p.live = false;
  ps.texts.length = 0;
}
