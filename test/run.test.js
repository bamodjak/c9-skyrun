import test from "node:test";
import assert from "node:assert/strict";
import { createRun, step, tap, pickTarget, resizeRun, remainingMs, corePos, isSlow, isShielded, isMagnet } from "../public/src/core/run.js";
import { CHALLENGE, LEVELS, levelById } from "../public/src/core/levels.js";
import { POWERS } from "../public/src/core/config.js";
import { FRAME, TABLET, PHONE, newRun, playOut, stepUntil } from "./helpers.js";

const L = id => levelById(id);

test("same seed gives the same run (deterministic)", () => {
  const sig = seed => playOut(newRun(CHALLENGE, seed)).filter(e => e.type === "spawn").map(e => `${e.kind}:${Math.round(e.x)}:${Math.round(e.y)}`);
  const a = sig(42);
  assert.deepEqual(a, sig(42));
  assert.notDeepEqual(a, sig(43));
  assert.ok(a.length > 60, `expected a busy run, got ${a.length} spawns`);
});

test("Challenge lasts its duration, passes every wave in order, then ends once", () => {
  const run = newRun(CHALLENGE, 7);
  const evs = playOut(run);
  assert.deepEqual(evs.filter(e => e.type === "wave").map(e => e.wave.id), CHALLENGE.waves.slice(1).map(w => w.id));
  assert.equal(evs.filter(e => e.type === "end").length, 1);
  assert.ok(run.elapsed >= CHALLENGE.durationMs && run.elapsed < CHALLENGE.durationMs + 100);
  assert.equal(remainingMs(run), 0);
  assert.equal(run.targets.length, 0);
  assert.equal(step(run, FRAME).length, 0);
  assert.equal(tap(run, 100, 300), null);
});

test("targets stay on screen (swarms enter from the sides) and respect the cap", () => {
  for (const l of [CHALLENGE, ...LEVELS]) {
    const run = newRun(l, 99, PHONE);
    playOut(run, r => {
      let weight = 0;
      for (const t of r.targets) {
        weight += t.weight;
        if (t.kind === "swarm") continue;
        assert.ok(t.x >= t.r - 0.01 && t.x <= r.bounds.w - t.r + 0.01, `${l.id} x in bounds`);
        assert.ok(t.y >= r.bounds.top + t.r - 0.01 && t.y <= r.bounds.h - r.bounds.bottom - t.r + 0.01, `${l.id} y in bounds`);
      }
      assert.ok(weight <= r.wave.maxActive + 1.5, `${l.id} cap`);
    });
  }
});

test("frame time is clamped: a long freeze cannot skip the game", () => {
  const run = newRun(CHALLENGE, 1);
  step(run, 60_000);
  assert.ok(run.elapsed <= 100);
});

test("hit, miss and HUD taps", () => {
  const run = newRun(LEVELS[0], 11);
  stepUntil(run, r => r.targets.length > 0);
  const t = run.targets[0];
  const id = t.id;
  const res = tap(run, t.x + t.r * 0.5, t.y);
  assert.equal(res.type, "hit");
  assert.ok(res.points >= 100);
  assert.ok(!run.targets.some(x => x.id === id));
  assert.equal(run.stats.hits, 1);
  const miss = tap(run, 3, TABLET.h - 3);
  assert.equal(miss.type, "miss");
  assert.equal(run.stats.streak, 0);
  assert.equal(tap(run, TABLET.w / 2, 5), null, "HUD strip is ignored");
});

test("targets are pooled: popped targets are reused by later spawns", () => {
  const run = newRun(LEVELS[0], 3);
  const seen = new Set();
  let reused = false;
  playOut(run, r => {
    for (const t of r.targets) {
      if (seen.has(t) && t.age < 20) reused = true;
      seen.add(t);
    }
  });
  assert.ok(reused, "a target object was reused");
  assert.ok(seen.size < 40, `few objects for a whole level (${seen.size})`);
});

test("storms cost points and the streak; escapes break the streak", () => {
  const run = newRun(L("thunderheads"), 5);
  run.stats.score = 1000;
  run.stats.streak = 7;
  stepUntil(run, r => r.targets.some(t => t.kind === "storm"));
  const s = run.targets.find(t => t.kind === "storm");
  const res = tap(run, s.x, s.y);
  assert.equal(res.type, "storm");
  assert.equal(res.points, -250);
  assert.equal(run.stats.streak, 0);
  const evs = playOut(run);
  assert.ok(evs.some(e => e.type === "escape"));
});

test("wind: gusts are announced, then push clouds sideways", () => {
  const run = newRun(L("crosswind"), 2);
  const evs = [];
  let maxWind = 0;
  for (let i = 0; i < 1200; i++) {
    for (const e of step(run, FRAME)) evs.push(e);
    maxWind = Math.max(maxWind, Math.abs(run.wind.x));
  }
  const warn = evs.findIndex(e => e.type === "gustWarn"), gust = evs.findIndex(e => e.type === "gust");
  assert.ok(warn >= 0 && gust > warn, "warning comes before the gust");
  assert.equal(evs[warn].dir, evs[gust].dir, "the arrow points where the gust blows");
  assert.ok(evs.filter(e => e.type === "gust").length >= 3);
  assert.ok(maxWind > 150, `gust strength ${maxWind}`);
  // calm level: no wind at all
  assert.ok(!playOut(newRun(LEVELS[0], 2)).some(e => e.type === "gust"));
});

test("chain: must be tapped in order; completing it pays a bonus", () => {
  const run = newRun(L("chain-reaction"), 4);
  assert.ok(stepUntil(run, r => r.targets.some(t => t.kind === "chain" && t.order === 0)));
  const group = run.targets.find(t => t.kind === "chain" && t.order === 0).group;
  const members = () => run.targets.filter(t => t.group === group).sort((a, b) => a.order - b.order);
  const len = run.chains[group].len;
  const last = members().at(-1);
  const wrong = tap(run, last.x, last.y);
  assert.equal(wrong.type, "wrong");
  assert.equal(wrong.need, 1);
  assert.equal(members().length, len, "wrong order pops nothing");
  let res;
  for (let i = 0; i < len; i++) {
    const t = members()[0];
    res = tap(run, t.x, t.y);
    assert.equal(res.type, "hit");
    assert.equal(res.order, i);
  }
  assert.ok(res.chainDone > 0);
  assert.equal(run.stats.chains, 1);
});

test("a chain member escaping breaks the chain (the rest score as plain clouds)", () => {
  const run = newRun(L("chain-reaction"), 4);
  stepUntil(run, r => r.targets.some(t => t.kind === "chain"));
  const group = run.targets.find(t => t.kind === "chain").group;
  const evs = [];
  for (let i = 0; i < 400 && !evs.some(e => e.type === "chainBreak" && e.group === group); i++) for (const e of step(run, FRAME)) evs.push(e);
  assert.ok(evs.some(e => e.type === "chainBreak"));
});

test("power-ups: slow-time slows targets but not the round clock", () => {
  const run = newRun(L("power-surge"), 1);
  run.powers.slowUntil = 5_000;
  stepUntil(run, r => r.targets.length > 0);
  const t = run.targets[0];
  const age0 = t.age, el0 = run.elapsed;
  step(run, FRAME);
  assert.ok(isSlow(run));
  assert.ok(Math.abs((t.age - age0) - FRAME * POWERS.slow.factor) < 0.01);
  assert.ok(Math.abs((run.elapsed - el0) - FRAME) < 0.01);
});

test("power-ups: tapping a bubble activates it; shield absorbs one storm; magnet pops nearby clouds", () => {
  const run = newRun(L("power-surge"), 8);
  assert.ok(stepUntil(run, r => r.targets.some(t => t.kind === "power")));
  const p = run.targets.find(t => t.kind === "power");
  const res = tap(run, p.x, p.y);
  assert.equal(res.type, "power");
  assert.ok(["slow", "magnet", "shield"].includes(res.power));

  const s = newRun(L("power-surge"), 9);
  s.powers.shieldUntil = 60_000;
  assert.ok(stepUntil(s, r => r.targets.some(t => t.kind === "storm")));
  s.stats.streak = 4;
  const storm = s.targets.find(t => t.kind === "storm");
  const blocked = tap(s, storm.x, storm.y);
  assert.equal(blocked.type, "shielded");
  assert.equal(s.stats.streak, 4, "shield keeps the streak");
  assert.ok(!isShielded(s), "shield is used up");

  const m = newRun(LEVELS[0], 3);
  m.powers.magnetUntil = 60_000;
  assert.ok(stepUntil(m, r => r.targets.length >= 2));
  const [a, b] = m.targets;
  const midX = (a.x + b.x) / 2, midY = (a.y + b.y) / 2;
  a.x = midX - 30; a.y = midY; b.x = midX + 30; b.y = midY; // put two clouds side by side
  a.kind = b.kind = "cloud";
  const pop = tap(m, a.x, a.y);
  assert.ok(isMagnet(m));
  assert.equal(pop.type, "hit");
  assert.ok(pop.extra && pop.extra.length >= 1, "magnet popped the neighbour");
  assert.equal(m.stats.hits, 1 + pop.extra.length);
});

test("armored clouds crack before they break", () => {
  const run = newRun(L("thunderheads"), 2);
  assert.ok(stepUntil(run, r => r.targets.some(t => t.kind === "armored")));
  const t = run.targets.find(x => x.kind === "armored");
  const hp = t.hp;
  assert.equal(hp, 3);
  for (let i = 1; i < hp; i++) {
    const r = tap(run, t.x, t.y);
    assert.equal(r.type, "crack");
    assert.equal(r.hp, hp - i);
  }
  const last = tap(run, t.x, t.y);
  assert.equal(last.type, "hit");
  assert.equal(last.kind, "armored");
});

test("swarm puffs stream across and leave without breaking the streak", () => {
  const run = newRun(L("night-parade"), 6);
  assert.ok(stepUntil(run, r => r.targets.some(t => t.kind === "swarm")));
  const n = run.targets.filter(t => t.kind === "swarm").length;
  assert.ok(n >= 5);
  run.stats.streak = 9;
  const before = run.stats.escaped;
  // let them all fly off with no taps; other targets may escape, so only check swarm puffs never count
  let swarmEscapes = 0;
  for (let i = 0; i < 400; i++) for (const e of step(run, FRAME)) if (e.type === "escape" && e.kind === "swarm") swarmEscapes++;
  assert.equal(swarmEscapes, 0);
  assert.ok(run.stats.escaped >= before);
});

test("boss: cores take damage, phases advance, defeat ends the level early with a bonus", () => {
  const run = newRun(L("tempest"), 3, PHONE);
  const boss = run.boss;
  assert.ok(boss && boss.hp === boss.maxHp);
  const phases = [];
  let res;
  for (let guard = 0; guard < 50_000 && !boss.down; guard++) {
    for (const e of step(run, FRAME)) if (e.type === "bossPhase") phases.push(e.phase);
    const i = boss.cores.findIndex(c => c.live && run.elapsed >= c.readyAt);
    if (i >= 0) {
      const p = corePos(boss, i);
      res = tap(run, p.x, p.y);
      assert.equal(res.type, "core");
    }
  }
  assert.ok(boss.down);
  assert.deepEqual(phases, [2, 3]);
  assert.ok(res.bossDown >= 5_000);
  assert.ok(run.stats.bossDefeated);
  const evs = playOut(run);
  const end = evs.find(e => e.type === "end");
  assert.ok(end && run.elapsed < L("tempest").durationMs, "level ends after the boss falls");
  assert.ok(end.summary.bossDefeated);
});

test("boss throws lightning storms and its body is not a miss", () => {
  const run = newRun(L("tempest"), 3);
  const evs = [];
  for (let i = 0; i < 600; i++) for (const e of step(run, FRAME)) evs.push(e);
  assert.ok(evs.some(e => e.type === "bolt"));
  const body = tap(run, run.boss.x, run.boss.y + run.boss.r * 0.7);
  assert.ok(body && (body.type === "bossBody" || body.type === "core"));
  assert.equal(run.stats.misses, 0);
});

test("pickTarget chooses the closest target within reach", () => {
  const ts = [{ x: 100, y: 100, r: 40 }, { x: 160, y: 100, r: 40 }];
  assert.equal(pickTarget(ts, 125, 100, 0), ts[0]);
  assert.equal(pickTarget(ts, 140, 100, 0), ts[1]);
  assert.equal(pickTarget(ts, 400, 400, 16), null);
});

test("resizing keeps targets and the boss on screen", () => {
  for (const l of [CHALLENGE, L("tempest")]) {
    const run = createRun({ seed: 5, level: l, bounds: TABLET });
    stepUntil(run, r => r.targets.length >= 2);
    resizeRun(run, { w: 412, h: 600 });
    for (const t of run.targets) {
      if (t.kind === "swarm") continue;
      assert.ok(t.x <= 412 - t.r + 0.01 && t.y <= 600 - run.bounds.bottom - t.r + 0.01);
    }
    if (run.boss) assert.ok(run.boss.x + run.boss.r * 0.9 <= 412 + 0.01);
  }
});
