import test from "node:test";
import assert from "node:assert/strict";
import { createRun, step, tap, pickTarget, resizeRun } from "../public/src/core/run.js";
import { ROUND_MS, PHASES, phaseAt } from "../public/src/core/config.js";
import { createRng } from "../public/src/core/rng.js";

const B = { w: 1280, h: 800 };
const FRAME = 16.6;

function playOut(run, onFrame = () => {}) {
  const all = [];
  let guard = 0;
  while (!run.over && guard++ < 20000) {
    all.push(...step(run, FRAME));
    onFrame(run);
  }
  return all;
}

test("same seed gives the same run (deterministic)", () => {
  const a = createRun({ seed: 42, bounds: B });
  const b = createRun({ seed: 42, bounds: B });
  const ea = playOut(a).filter(e => e.type === "spawn").map(e => [e.target.kind, Math.round(e.target.x), Math.round(e.target.y)]);
  const eb = playOut(b).filter(e => e.type === "spawn").map(e => [e.target.kind, Math.round(e.target.x), Math.round(e.target.y)]);
  assert.deepEqual(ea, eb);
  assert.ok(ea.length > 60, `expected a busy run, got ${ea.length} spawns`);
});

test("a run lasts exactly ROUND_MS, passes all phases, then ends once", () => {
  const run = createRun({ seed: 7, bounds: B });
  const evs = playOut(run);
  const phases = evs.filter(e => e.type === "phase").map(e => e.phase.id);
  assert.deepEqual(phases, PHASES.slice(1).map(p => p.id));
  const ends = evs.filter(e => e.type === "end");
  assert.equal(ends.length, 1);
  assert.ok(run.elapsed >= ROUND_MS && run.elapsed < ROUND_MS + 100);
  assert.equal(run.targets.length, 0);
  assert.deepEqual(step(run, FRAME), []);
  assert.equal(tap(run, 100, 300), null);
});

test("round length is inside the 60-90 s booth window", () => {
  assert.ok(ROUND_MS >= 60_000 && ROUND_MS <= 90_000);
});

test("targets stay inside the play area and never exceed the phase cap", () => {
  const run = createRun({ seed: 99, bounds: B });
  playOut(run, r => {
    const p = phaseAt(r.elapsed);
    assert.ok(r.targets.length <= p.maxActive);
    for (const t of r.targets) {
      assert.ok(t.x >= t.r - 0.001 && t.x <= B.w - t.r + 0.001, "x in bounds");
      assert.ok(t.y >= r.bounds.top + t.r - 0.001 && t.y <= B.h - r.bounds.bottom - t.r + 0.001, "y in bounds");
    }
  });
});

test("no storms in Lift-off; storms and drift appear later", () => {
  const run = createRun({ seed: 3, bounds: B });
  const spawns = playOut(run).filter(e => e.type === "spawn").map(e => e.target);
  assert.ok(spawns.filter(t => t.born < PHASES[0].until).every(t => t.kind !== "storm"));
  assert.ok(spawns.some(t => t.kind === "storm"));
  assert.ok(spawns.some(t => t.kind === "gold"));
  assert.ok(spawns.filter(t => t.born >= PHASES[1].until).some(t => t.vx !== 0 || t.vy !== 0));
});

test("tapping: hit removes the target and scores; empty sky is a miss; HUD strip ignored", () => {
  const run = createRun({ seed: 11, bounds: B });
  while (run.targets.length === 0) step(run, FRAME);
  const t = run.targets.find(x => x.kind !== "storm") ?? run.targets[0];
  const res = tap(run, t.x + t.r * 0.5, t.y);
  assert.equal(res.type, t.kind === "storm" ? "storm" : "hit");
  assert.ok(!run.targets.includes(t));
  if (res.type === "hit") assert.ok(res.points >= 100);
  const far = tap(run, 5, B.h - 5);
  assert.ok(far === null || far.type === "miss" || far.type === "hit");
  const hud = tap(run, B.w / 2, 5);
  assert.equal(hud, null);
});

test("storm tap penalises", () => {
  let run;
  for (let seed = 1; seed < 200; seed++) {
    run = createRun({ seed, bounds: B });
    while (!run.over && !run.targets.some(t => t.kind === "storm")) step(run, FRAME);
    if (!run.over) break;
  }
  // give some score first
  run.stats.score = 1000;
  const s = run.targets.find(t => t.kind === "storm");
  const res = tap(run, s.x, s.y);
  assert.equal(res.type, "storm");
  assert.equal(run.stats.score, 750);
});

test("pickTarget chooses the closest centre and respects touch slop", () => {
  const ts = [{ id: 1, x: 100, y: 100, r: 40 }, { id: 2, x: 150, y: 100, r: 40 }];
  assert.equal(pickTarget(ts, 130, 100, 0).id, 2);
  assert.equal(pickTarget(ts, 100, 100, 0).id, 1);
  assert.equal(pickTarget(ts, 100, 150, 0), null);
  assert.equal(pickTarget(ts, 100, 150, 12).id, 1);
});

test("huge frame gaps are clamped (frozen tab cannot skip the game)", () => {
  const run = createRun({ seed: 5, bounds: B });
  step(run, 60_000);
  assert.ok(run.elapsed <= 100);
});

test("resizing keeps live targets on screen", () => {
  const run = createRun({ seed: 8, bounds: B });
  while (run.targets.length < 2) step(run, FRAME);
  resizeRun(run, { w: 600, h: 900 });
  for (const t of run.targets) {
    assert.ok(t.x <= 600 - t.r + 0.001);
    assert.ok(t.y <= 900 - run.bounds.bottom - t.r + 0.001);
  }
});

test("a skilled bot scores far more than an idle player", () => {
  const idle = createRun({ seed: 21, bounds: B });
  playOut(idle);
  const pro = createRun({ seed: 21, bounds: B });
  const rng = createRng(1);
  playOut(pro, r => {
    for (const t of [...r.targets]) {
      if (t.kind !== "storm" && r.elapsed - t.born > 300 && rng.next() < 0.5) tap(r, t.x, t.y);
    }
  });
  assert.equal(idle.stats.score, 0);
  assert.ok(pro.stats.score > 8000, `bot scored ${pro.stats.score}`);
});

test("soak: 300 back-to-back runs on fresh objects stay bounded", () => {
  let maxTargets = 0;
  for (let i = 0; i < 300; i++) {
    const run = createRun({ seed: i + 1000, bounds: B });
    let n = 0;
    while (!run.over) {
      step(run, 50);
      maxTargets = Math.max(maxTargets, run.targets.length);
      if (++n % 3 === 0 && run.targets[0]) tap(run, run.targets[0].x, run.targets[0].y);
    }
    assert.equal(run.targets.length, 0);
    assert.ok(Number.isFinite(run.stats.score));
  }
  assert.ok(maxTargets <= Math.max(...PHASES.map(p => p.maxActive)));
});
