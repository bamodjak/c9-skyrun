// One SkyRun round as plain data. No DOM, no canvas, no clock: the caller
// feeds elapsed time with step() and taps with tap(). This keeps the game
// deterministic for a given seed, testable in Node, and guarantees that a
// new player always starts from a fresh object (clean booth reset).

import { ROUND_MS, TOUCH_SLOP, phaseAt } from "./config.js";
import { createRng } from "./rng.js";
import { applyEvent, createStats, summarize } from "./scoring.js";

const MAX_DT = 100; // a frozen tab or long GC pause can never skip gameplay

/**
 * @param {{seed:number, bounds:{w:number,h:number,top?:number,bottom?:number,scale?:number}}} opts
 */
export function createRun({ seed, bounds }) {
  return {
    seed,
    rng: createRng(seed),
    bounds: normalizeBounds(bounds),
    elapsed: 0,
    nextSpawnAt: 400,
    nextId: 1,
    targets: [],
    stats: createStats(),
    over: false,
    phaseId: phaseAt(0).id,
  };
}

export function normalizeBounds(b) {
  const scale = b.scale ?? Math.max(0.55, Math.min(1.4, Math.min(b.w, b.h) / 820));
  return { w: b.w, h: b.h, top: b.top ?? 90 * scale, bottom: b.bottom ?? 24 * scale, scale };
}

/** Keep targets inside a resized screen. */
export function resizeRun(run, bounds) {
  run.bounds = normalizeBounds(bounds);
  for (const t of run.targets) clampTarget(run.bounds, t);
}

function clampTarget(b, t) {
  const r = t.r;
  t.x = Math.min(b.w - r, Math.max(r, t.x));
  t.y = Math.min(b.h - b.bottom - r, Math.max(b.top + r, t.y));
}

export function remainingMs(run) {
  return Math.max(0, ROUND_MS - run.elapsed);
}

/**
 * Advance the run. Returns gameplay events for effects/sound:
 * {type:"spawn"|"escape"|"phase"|"end", ...}
 */
export function step(run, dtMs) {
  const events = [];
  if (run.over) return events;
  const dt = Math.max(0, Math.min(MAX_DT, dtMs));
  run.elapsed += dt;

  const phase = phaseAt(run.elapsed);
  if (phase.id !== run.phaseId) {
    run.phaseId = phase.id;
    events.push({ type: "phase", phase });
  }

  // move + expire
  const b = run.bounds;
  for (let i = run.targets.length - 1; i >= 0; i--) {
    const t = run.targets[i];
    if (t.vx || t.vy) {
      t.x += (t.vx * dt) / 1000;
      t.y += (t.vy * dt) / 1000;
      if (t.x < t.r || t.x > b.w - t.r) t.vx = -t.vx;
      if (t.y < b.top + t.r || t.y > b.h - b.bottom - t.r) t.vy = -t.vy;
      clampTarget(b, t);
    }
    if (run.elapsed >= t.born + t.life) {
      run.targets.splice(i, 1);
      if (t.kind !== "storm") {
        applyEvent(run.stats, { type: "escape" });
        events.push({ type: "escape", target: t });
      }
    }
  }

  // spawn
  while (run.elapsed >= run.nextSpawnAt && run.elapsed < ROUND_MS) {
    if (run.targets.length < phase.maxActive) {
      const t = spawnTarget(run, phase);
      if (t) {
        run.targets.push(t);
        events.push({ type: "spawn", target: t });
      }
    }
    run.nextSpawnAt += phase.spawnEvery * run.rng.range(0.8, 1.2);
  }

  if (run.elapsed >= ROUND_MS) {
    run.over = true;
    run.targets.length = 0;
    events.push({ type: "end", summary: summarize(run.stats) });
  }
  return events;
}

function spawnTarget(run, phase) {
  const { rng, bounds: b } = run;
  const roll = rng.next();
  const kind = roll < phase.stormChance ? "storm" : roll < phase.stormChance + phase.goldChance ? "gold" : "cloud";
  const r = Math.round(phase.radius * (kind === "gold" ? 0.8 : 1) * b.scale);
  const minX = r, maxX = b.w - r;
  const minY = b.top + r, maxY = b.h - b.bottom - r;
  if (maxX <= minX || maxY <= minY) return null;
  // try a few spots that don't overlap live targets
  for (let attempt = 0; attempt < 12; attempt++) {
    const x = rng.range(minX, maxX);
    const y = rng.range(minY, maxY);
    const clear = run.targets.every(o => Math.hypot(o.x - x, o.y - y) > o.r + r + 12 * b.scale);
    if (!clear) continue;
    const angle = rng.range(0, Math.PI * 2);
    const speed = phase.drift * b.scale * rng.range(0.5, 1);
    return {
      id: run.nextId++,
      kind, x, y, r,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      born: run.elapsed,
      life: Math.round(phase.life * (kind === "gold" ? 0.75 : kind === "storm" ? 1.3 : 1)),
    };
  }
  return null;
}

/** Find which target (if any) a tap lands on. Closest center wins. */
export function pickTarget(targets, x, y, slop) {
  let best = null, bestD = Infinity;
  for (const t of targets) {
    const d = Math.hypot(t.x - x, t.y - y);
    if (d <= t.r + slop && d < bestD) {
      best = t;
      bestD = d;
    }
  }
  return best;
}

/**
 * Register a tap. Returns {type:"hit"|"storm"|"miss", target?, points}.
 * Taps outside the play area (e.g. on the HUD) are ignored and return null.
 */
export function tap(run, x, y) {
  if (run.over) return null;
  const b = run.bounds;
  if (y < b.top * 0.6) return null; // HUD strip: never punish a stray HUD touch
  const t = pickTarget(run.targets, x, y, TOUCH_SLOP * b.scale);
  if (!t) {
    applyEvent(run.stats, { type: "miss" });
    return { type: "miss", points: 0, x, y };
  }
  run.targets.splice(run.targets.indexOf(t), 1);
  if (t.kind === "storm") {
    const points = applyEvent(run.stats, { type: "storm" });
    return { type: "storm", target: t, points, x: t.x, y: t.y };
  }
  const reactionMs = run.elapsed - t.born;
  const points = applyEvent(run.stats, { type: "hit", kind: t.kind, reactionMs, lifeMs: t.life });
  return { type: "hit", target: t, points, reactionMs, x: t.x, y: t.y };
}
