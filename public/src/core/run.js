// One SkyRun round (a level or the booth Challenge) as plain data. No DOM,
// no canvas, no clock: the caller feeds elapsed time with step() and taps
// with tap(). Deterministic for a given seed, testable in Node, and every
// player starts from a fresh object (clean booth reset).
//
// Two clocks: `elapsed` is the round clock (timer, waves). `sky` is the
// target clock: it runs slower while Slow-time is active, so targets age,
// move and spawn slower but the round still ends on time.
//
// Targets come from a per-run pool and per-step events reuse one array, so
// a run allocates almost nothing per frame.

import { POWERS, TOUCH_SLOP } from "./config.js";
import { CHALLENGE, waveAt } from "./levels.js";
import { createRng } from "./rng.js";
import { applyEvent, createStats, summarize } from "./scoring.js";

const MAX_DT = 100; // a frozen tab or long GC pause can never skip gameplay
const GUST_MS = 1_800;
const GUST_WARN_MS = 900;
const POWER_KINDS = ["slow", "magnet", "shield"];

/**
 * @param {{seed:number, bounds:{w:number,h:number,top?:number,bottom?:number,scale?:number}, level?:object}} opts
 */
export function createRun({ seed, bounds, level = CHALLENGE }) {
  const b = normalizeBounds(bounds);
  const first = level.waves[0];
  return {
    seed,
    level,
    rng: createRng(seed),
    bounds: b,
    elapsed: 0,
    sky: 0,
    nextSpawnAt: 350,
    nextId: 1,
    nextGroup: 1,
    targets: [],
    pool: [],
    events: [],
    chains: {},
    stats: createStats(),
    over: false,
    endAt: 0,
    wave: first,
    wind: { x: 0, dir: 1, nextGustAt: 0, gustStart: 0, gustUntil: 0, warned: false },
    powers: { slowUntil: 0, magnetUntil: 0, shieldUntil: 0 },
    boss: level.boss ? createBoss(level.boss, b) : null,
  };
}

export function normalizeBounds(b) {
  const scale = b.scale ?? Math.max(0.55, Math.min(1.4, Math.min(b.w, b.h) / 820));
  return { w: b.w, h: b.h, top: b.top ?? 90 * scale, bottom: b.bottom ?? 24 * scale, scale };
}

function createBoss(cfg, b) {
  const r = bossRadius(b);
  return {
    x: b.w / 2, y: b.top + r * 1.05, r,
    hp: cfg.hp, maxHp: cfg.hp, dir: 1, phase: 1, spin: 0,
    cores: Array.from({ length: 3 }, (_, i) => ({ a: (i * Math.PI * 2) / 3, readyAt: 0, live: i < cfg.cores })),
    nextBoltAt: 2_500, hurt: 0, down: false,
  };
}

function bossRadius(b) {
  return Math.round(Math.max(60, Math.min(b.w * 0.2, b.h * 0.17, 170)));
}

/** Keep targets (and the boss) inside a resized screen. */
export function resizeRun(run, bounds) {
  run.bounds = normalizeBounds(bounds);
  for (const t of run.targets) if (t.kind !== "swarm") clampTarget(run.bounds, t);
  if (run.boss) {
    run.boss.r = bossRadius(run.bounds);
    run.boss.x = Math.min(run.bounds.w - run.boss.r, Math.max(run.boss.r, run.boss.x));
    run.boss.y = run.bounds.top + run.boss.r * 1.05;
  }
}

function clampTarget(b, t) {
  const r = t.r;
  t.x = Math.min(b.w - r, Math.max(r, t.x));
  t.y = Math.min(b.h - b.bottom - r, Math.max(b.top + r, t.y));
}

export function remainingMs(run) {
  return Math.max(0, run.level.durationMs - run.elapsed);
}

export const isSlow = run => run.elapsed < run.powers.slowUntil;
export const isMagnet = run => run.elapsed < run.powers.magnetUntil;
export const isShielded = run => run.elapsed < run.powers.shieldUntil;

// ------------------------------------------------------------------ pool

function acquire(run) {
  const t = run.pool.pop() || {
    id: 0, kind: "cloud", x: 0, y: 0, r: 0, vx: 0, vy: 0, age: 0, life: 0, hp: 1, maxHp: 1,
    group: 0, order: 0, power: "", weight: 1, baseY: 0, amp: 0, wrongAt: -1e9,
  };
  t.id = run.nextId++;
  t.vx = t.vy = t.age = t.amp = t.baseY = 0;
  t.hp = t.maxHp = 1;
  t.group = t.order = 0;
  t.power = "";
  t.weight = 1;
  t.wrongAt = -1e9;
  return t;
}

function removeAt(run, i) {
  const t = run.targets[i];
  run.targets.splice(i, 1);
  run.pool.push(t);
  return t;
}

function remove(run, t) {
  const i = run.targets.indexOf(t);
  if (i >= 0) removeAt(run, i);
}

// ------------------------------------------------------------------ step

/**
 * Advance the run. Returns this step's events (the array is reused by the
 * next step; copy it to keep it): spawn, escape, wave, gustWarn, gust,
 * powerEnd, chainBreak, bolt, bossPhase, end.
 */
export function step(run, dtMs) {
  const events = run.events;
  events.length = 0;
  if (run.over) return events;
  const dt = Math.max(0, Math.min(MAX_DT, dtMs));
  run.elapsed += dt;
  const slow = isSlow(run);
  const tdt = slow ? dt * POWERS.slow.factor : dt;
  run.sky += tdt;

  const w = waveAt(run.level, run.elapsed);
  if (w !== run.wave) {
    run.wave = w;
    events.push({ type: "wave", wave: w });
  }

  updatePowers(run, events);
  updateWind(run, w, tdt, events);
  moveTargets(run, tdt, events);
  if (run.boss && !run.boss.down) updateBoss(run, dt, tdt, events);

  // spawn on the sky clock (slows down with Slow-time)
  const ending = run.endAt > 0 || run.elapsed >= run.level.durationMs;
  while (!ending && run.sky >= run.nextSpawnAt) {
    if (activeWeight(run) < w.maxActive) spawn(run, w, events);
    run.nextSpawnAt += w.spawnEvery * run.rng.range(0.8, 1.2);
  }

  if (run.elapsed >= run.level.durationMs || (run.endAt && run.elapsed >= run.endAt)) {
    run.over = true;
    while (run.targets.length) removeAt(run, run.targets.length - 1);
    events.push({ type: "end", summary: summarize(run.stats) });
  }
  return events;
}

function updatePowers(run, events) {
  const p = run.powers;
  for (const id of POWER_KINDS) {
    const key = id + "Until";
    if (p[key] && run.elapsed >= p[key]) {
      p[key] = 0;
      events.push({ type: "powerEnd", power: id });
    }
  }
}

function updateWind(run, w, tdt, events) {
  const wind = run.wind;
  if (!w.wind) {
    wind.x *= Math.max(0, 1 - tdt / 400);
    wind.nextGustAt = 0;
    wind.warned = false;
    return;
  }
  if (!wind.nextGustAt) wind.nextGustAt = run.sky + 1_600;
  if (!wind.warned && run.sky >= wind.nextGustAt - GUST_WARN_MS) {
    wind.warned = true;
    wind.dir = run.rng.chance(0.5) ? 1 : -1;
    events.push({ type: "gustWarn", dir: wind.dir });
  }
  if (run.sky >= wind.nextGustAt) {
    wind.gustStart = run.sky;
    wind.gustUntil = run.sky + GUST_MS;
    wind.nextGustAt += w.gustEvery;
    wind.warned = false;
    events.push({ type: "gust", dir: wind.dir });
  }
  const breeze = w.wind * 0.08 * wind.dir;
  if (run.sky < wind.gustUntil) {
    const k = (run.sky - wind.gustStart) / GUST_MS;
    wind.x = breeze + wind.dir * w.wind * Math.sin(Math.PI * k);
  } else {
    wind.x = breeze;
  }
}

function moveTargets(run, tdt, events) {
  const b = run.bounds;
  const windX = run.wind.x * b.scale;
  for (let i = run.targets.length - 1; i >= 0; i--) {
    const t = run.targets[i];
    t.age += tdt;
    if (t.kind === "swarm") {
      t.x += (t.vx * tdt) / 1000;
      t.y = t.baseY + Math.sin(t.age / 260 + t.order * 0.7) * t.amp;
    } else if (t.kind !== "chain") {
      t.x += ((t.vx + windX) * tdt) / 1000;
      t.y += (t.vy * tdt) / 1000;
      if (t.x < t.r) t.vx = Math.abs(t.vx);
      else if (t.x > b.w - t.r) t.vx = -Math.abs(t.vx);
      if (t.y < b.top + t.r) t.vy = Math.abs(t.vy);
      else if (t.y > b.h - b.bottom - t.r) t.vy = -Math.abs(t.vy);
      clampTarget(b, t);
    }
    if (t.age >= t.life) {
      removeAt(run, i);
      if (t.kind === "storm" || t.kind === "swarm" || t.kind === "power") continue;
      applyEvent(run.stats, { type: "escape" });
      events.push({ type: "escape", kind: t.kind, x: t.x, y: t.y });
      if (t.kind === "chain") breakChain(run, t.group, events);
    }
  }
}

function breakChain(run, group, events) {
  const c = run.chains[group];
  if (!c || c.broken) return;
  c.broken = true;
  events.push({ type: "chainBreak", group });
}

function updateBoss(run, dt, tdt, events) {
  const boss = run.boss, b = run.bounds, cfg = run.level.boss;
  const speed = cfg.speed * b.scale * (1 + 0.4 * (boss.phase - 1));
  boss.x += (boss.dir * speed * tdt) / 1000;
  if (boss.x < boss.r * 0.9) boss.dir = 1;
  else if (boss.x > b.w - boss.r * 0.9) boss.dir = -1;
  boss.spin += tdt * 0.0011 * boss.phase;
  boss.hurt = Math.max(0, boss.hurt - dt);
  const phase = boss.hp <= boss.maxHp / 3 ? 3 : boss.hp <= (boss.maxHp * 2) / 3 ? 2 : 1;
  if (phase !== boss.phase) {
    boss.phase = phase;
    boss.cores[Math.min(2, phase)].live = true;
    events.push({ type: "bossPhase", phase });
  }
  if (run.sky >= boss.nextBoltAt) {
    boss.nextBoltAt = run.sky + cfg.boltEvery / (1 + 0.35 * (boss.phase - 1)) * run.rng.range(0.8, 1.2);
    const t = spawnBolt(run);
    if (t) events.push({ type: "bolt", x: t.x, y: t.y });
  }
}

/** Where a boss core is right now. */
export function corePos(boss, i) {
  const c = boss.cores[i];
  const a = c.a + boss.spin;
  return { x: boss.x + Math.cos(a) * boss.r * 0.55, y: boss.y + Math.sin(a) * boss.r * 0.42, r: Math.max(26, boss.r * 0.26) };
}

function activeWeight(run) {
  let n = 0;
  for (const t of run.targets) n += t.weight;
  return n;
}

function playArea(run, r) {
  const b = run.bounds;
  let minY = b.top + r;
  if (run.boss && !run.boss.down) minY = Math.max(minY, run.boss.y + run.boss.r * 0.95 + r);
  return { minX: r, maxX: b.w - r, minY, maxY: b.h - b.bottom - r };
}

function freeSpot(run, a, r, x, y) {
  for (const o of run.targets) if (Math.hypot(o.x - x, o.y - y) <= o.r + r + 12 * run.bounds.scale) return false;
  return x >= a.minX && x <= a.maxX && y >= a.minY && y <= a.maxY;
}

function pickKind(rng, mix) {
  let total = 0;
  for (const k in mix) total += mix[k];
  let roll = rng.next() * total;
  for (const k in mix) {
    roll -= mix[k];
    if (roll < 0) return k;
  }
  return "cloud";
}

function spawn(run, w, events) {
  const kind = pickKind(run.rng, w.mix);
  if (kind === "chain") return spawnChain(run, w, events);
  if (kind === "swarm") return spawnSwarm(run, w, events);
  return spawnSingle(run, w, kind, events);
}

function spawnSingle(run, w, kind, events) {
  const { rng, bounds: b } = run;
  const size = kind === "gold" ? 0.8 : kind === "power" ? 0.78 : kind === "armored" ? 1.15 : 1;
  const r = Math.round(w.radius * size * b.scale);
  const a = playArea(run, r);
  if (a.maxX <= a.minX || a.maxY <= a.minY) return null;
  for (let attempt = 0; attempt < 12; attempt++) {
    const x = rng.range(a.minX, a.maxX), y = rng.range(a.minY, a.maxY);
    if (!freeSpot(run, a, r, x, y)) continue;
    const t = acquire(run);
    const angle = rng.range(0, Math.PI * 2);
    const speed = w.drift * b.scale * rng.range(0.5, 1) * (kind === "power" ? 0.5 : 1);
    t.kind = kind;
    t.x = x;
    t.y = y;
    t.r = r;
    t.vx = Math.cos(angle) * speed;
    t.vy = Math.sin(angle) * speed;
    t.life = Math.round(w.life * ({ gold: 0.75, storm: 1.3, power: 1.4, armored: 1.6 }[kind] ?? 1));
    if (kind === "armored") t.hp = t.maxHp = w.armorHp;
    if (kind === "power") t.power = POWER_KINDS[Math.floor(rng.next() * POWER_KINDS.length)];
    run.targets.push(t);
    events.push({ type: "spawn", kind, x, y });
    return t;
  }
  return null;
}

function spawnChain(run, w, events) {
  const { rng, bounds: b } = run;
  const len = w.chainLen;
  const r = Math.round(w.radius * 0.9 * b.scale);
  const a = playArea(run, r);
  if (a.maxX <= a.minX || a.maxY <= a.minY) return null;
  const gap = r * 2.7;
  for (let attempt = 0; attempt < 10; attempt++) {
    const pts = [[rng.range(a.minX, a.maxX), rng.range(a.minY, a.maxY)]];
    let heading = rng.range(0, Math.PI * 2);
    for (let i = 1; i < len && pts.length === i; i++) {
      for (let k = 0; k < 8; k++) {
        const h = heading + rng.range(-1.1, 1.1) + (k > 3 ? Math.PI : 0);
        const x = pts[i - 1][0] + Math.cos(h) * gap, y = pts[i - 1][1] + Math.sin(h) * gap;
        if (!freeSpot(run, a, r, x, y) || pts.some(p => Math.hypot(p[0] - x, p[1] - y) < r * 2.2)) continue;
        pts.push([x, y]);
        heading = h;
        break;
      }
    }
    if (pts.length < len || !freeSpot(run, a, r, pts[0][0], pts[0][1])) continue;
    const group = run.nextGroup++;
    run.chains[group] = { len, next: 0, broken: false };
    for (let i = 0; i < len; i++) {
      const t = acquire(run);
      t.kind = "chain";
      t.x = pts[i][0];
      t.y = pts[i][1];
      t.r = r;
      t.group = group;
      t.order = i;
      t.weight = 1 / len + 0.15;
      t.life = w.life + i * 450;
      run.targets.push(t);
    }
    events.push({ type: "spawn", kind: "chain", x: pts[0][0], y: pts[0][1] });
    return true;
  }
  return null;
}

function spawnSwarm(run, w, events) {
  const { rng, bounds: b } = run;
  const n = w.swarmSize;
  const r = Math.round(w.radius * 0.55 * b.scale);
  const a = playArea(run, r);
  if (a.maxY <= a.minY + r) return null;
  const fromLeft = rng.chance(0.5);
  const amp = Math.min(r * 1.6, (a.maxY - a.minY) / 2);
  const baseY = rng.range(a.minY + amp, Math.max(a.minY + amp, a.maxY - amp));
  const speed = (b.w + 4 * r) / (2.6 + rng.range(0, 0.8)); // px per s: crosses in ~3 s
  const spacing = r * 2.3;
  for (let i = 0; i < n; i++) {
    const t = acquire(run);
    t.kind = "swarm";
    t.r = r;
    t.order = i;
    t.weight = 1 / n;
    t.baseY = baseY;
    t.amp = amp;
    t.x = fromLeft ? -r - i * spacing : b.w + r + i * spacing;
    t.y = baseY;
    t.vx = fromLeft ? speed : -speed;
    t.life = ((b.w + 2 * r + i * spacing) / speed) * 1000;
    run.targets.push(t);
  }
  events.push({ type: "spawn", kind: "swarm", x: fromLeft ? 0 : b.w, y: baseY });
  return true;
}

function spawnBolt(run) {
  const boss = run.boss, b = run.bounds;
  const r = Math.round(44 * b.scale);
  const a = playArea(run, r);
  if (a.maxY <= a.minY) return null;
  const t = acquire(run);
  t.kind = "storm";
  t.r = r;
  t.x = Math.min(a.maxX, Math.max(a.minX, boss.x + run.rng.range(-boss.r, boss.r)));
  t.y = a.minY;
  t.vx = 0;
  t.vy = run.rng.range(60, 120) * b.scale;
  t.life = 2_200;
  run.targets.push(t);
  return t;
}

// ------------------------------------------------------------------ tap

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
 * Register a tap. Returns a result {type, points, x, y, target?, ...} or
 * null for taps outside the play area (e.g. on the HUD).
 * Types: hit, crack, wrong, power, core, bossBody, storm, shielded, miss.
 * A hit may carry `chainDone` (bonus points) and `extra` (magnet pops).
 */
export function tap(run, x, y) {
  if (run.over) return null;
  const b = run.bounds;
  if (y < b.top * 0.6) return null; // HUD strip: never punish a stray HUD touch

  const boss = run.boss;
  if (boss && !boss.down) {
    const res = tapBoss(run, x, y);
    if (res) return res;
  }

  const slop = TOUCH_SLOP * b.scale;
  const magnet = isMagnet(run);
  const t = pickTarget(run.targets, x, y, magnet ? slop * 2.5 : slop);
  let res;
  if (!t) {
    res = { type: "miss", points: 0, x, y };
  } else {
    res = popTarget(run, t);
  }
  if (magnet && res.type !== "storm" && res.type !== "wrong") {
    const extra = magnetSweep(run, x, y);
    if (extra.length) {
      res.extra = extra;
      for (const e of extra) res.points += e.points;
      if (res.type === "miss") res.type = "hit";
    }
  }
  if (res.type === "miss") applyEvent(run.stats, { type: "miss" });
  return res;
}

function tapBoss(run, x, y) {
  const boss = run.boss, slop = TOUCH_SLOP * run.bounds.scale;
  for (let i = 0; i < boss.cores.length; i++) {
    const c = boss.cores[i];
    if (!c.live || run.elapsed < c.readyAt) continue;
    const p = corePos(boss, i);
    if (Math.hypot(p.x - x, p.y - y) > p.r + slop) continue;
    const points = applyEvent(run.stats, { type: "core" });
    boss.hp -= 1;
    boss.hurt = 220;
    c.a = run.rng.range(0, Math.PI * 2);
    c.readyAt = run.elapsed + run.level.boss.coreCooldown;
    const res = { type: "core", points, x: p.x, y: p.y, hp: boss.hp };
    if (boss.hp <= 0) {
      boss.down = true;
      res.bossDown = applyEvent(run.stats, { type: "bossDown", secondsLeft: remainingMs(run) / 1000 });
      res.points += res.bossDown;
      run.endAt = run.elapsed + 1_600;
      for (let k = run.targets.length - 1; k >= 0; k--) if (run.targets[k].kind === "storm") removeAt(run, k);
    }
    return res;
  }
  if (Math.hypot(boss.x - x, (boss.y - y) * 1.25) <= boss.r) return { type: "bossBody", points: 0, x, y };
  return null;
}

function popTarget(run, t) {
  const x = t.x, y = t.y;
  switch (t.kind) {
    case "storm": {
      remove(run, t);
      if (isShielded(run)) {
        run.powers.shieldUntil = 0;
        applyEvent(run.stats, { type: "shielded" });
        return { type: "shielded", points: 0, x, y, target: t };
      }
      return { type: "storm", points: applyEvent(run.stats, { type: "storm" }), x, y, target: t };
    }
    case "power": {
      remove(run, t);
      const p = POWERS[t.power];
      run.powers[t.power + "Until"] = run.elapsed + p.ms;
      return { type: "power", power: t.power, points: applyEvent(run.stats, { type: "power" }), x, y, target: t };
    }
    case "armored":
      if (t.hp > 1) {
        t.hp -= 1;
        t.r = Math.round(t.r * 0.88);
        t.age = Math.max(0, t.age - 500);
        return { type: "crack", points: applyEvent(run.stats, { type: "crack" }), x, y, target: t, hp: t.hp };
      }
      return scoreHit(run, t, "armored");
    case "chain": {
      const c = run.chains[t.group];
      if (c && !c.broken && t.order !== c.next) {
        t.wrongAt = run.elapsed;
        return { type: "wrong", points: 0, x, y, target: t, need: c.next + 1 };
      }
      const res = scoreHit(run, t, c && !c.broken ? "chain" : "cloud");
      if (c && !c.broken) {
        c.next += 1;
        res.order = t.order;
        res.chainLen = c.len;
        if (c.next >= c.len) {
          res.chainDone = applyEvent(run.stats, { type: "chainDone", length: c.len });
          res.points += res.chainDone;
          delete run.chains[t.group];
        }
      }
      return res;
    }
    default:
      return scoreHit(run, t, t.kind);
  }
}

function scoreHit(run, t, kind) {
  remove(run, t);
  const reactionMs = Math.round(t.age);
  const points = applyEvent(run.stats, { type: "hit", kind, reactionMs, lifeMs: t.life, order: t.order });
  return { type: "hit", kind: t.kind, points, reactionMs, x: t.x, y: t.y, target: t };
}

function magnetSweep(run, x, y) {
  const radius = POWERS.magnet.radius * run.bounds.scale;
  const out = [];
  for (let i = run.targets.length - 1; i >= 0; i--) {
    const t = run.targets[i];
    if (t.kind !== "cloud" && t.kind !== "gold" && t.kind !== "swarm") continue;
    if (Math.hypot(t.x - x, t.y - y) > radius + t.r) continue;
    out.push(scoreHit(run, t, t.kind));
  }
  return out;
}
