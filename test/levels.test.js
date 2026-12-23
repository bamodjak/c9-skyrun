import test from "node:test";
import assert from "node:assert/strict";
import { LEVELS, CHALLENGE, levelById, waveAt, starsFor, gradeFor } from "../public/src/core/levels.js";
import { createBot, SKILLS } from "../public/src/core/bot.js";
import { step, tap } from "../public/src/core/run.js";
import { FRAME, PHONE, PHONE_LAND, TABLET, newRun, playOut } from "./helpers.js";

test("5 to 8 levels with unique ids, numbered in order", () => {
  assert.ok(LEVELS.length >= 5 && LEVELS.length <= 8);
  assert.equal(new Set(LEVELS.map(l => l.id)).size, LEVELS.length);
  LEVELS.forEach((l, i) => assert.equal(l.num, i + 1));
  assert.equal(new Set(LEVELS.map(l => l.mechanic)).size, LEVELS.length, "each level has its own mechanic");
  assert.equal(new Set(LEVELS.map(l => l.music)).size, LEVELS.length, "each level has its own music");
});

test("every level is well formed: waves ascending and ending at the duration, stars ascending", () => {
  for (const l of [...LEVELS, CHALLENGE]) {
    assert.ok(l.durationMs >= 30_000 && l.durationMs <= 90_000, l.id);
    let prev = 0;
    for (const w of l.waves) {
      assert.ok(w.until > prev, `${l.id} waves ascending`);
      prev = w.until;
      assert.ok(w.spawnEvery > 0 && w.maxActive > 0 && w.life > 0 && w.radius > 0);
    }
    assert.equal(prev, l.durationMs, `${l.id} last wave ends with the level`);
    assert.equal(l.stars.length, 3);
    assert.ok(l.stars[0] <= l.stars[1] && l.stars[1] <= l.stars[2], `${l.id} star goals ascending`);
  }
});

test("Challenge is a 60-90 s booth run that uses every level mechanic", () => {
  assert.ok(CHALLENGE.durationMs >= 60_000 && CHALLENGE.durationMs <= 90_000);
  const kinds = new Set(CHALLENGE.waves.flatMap(w => Object.keys(w.mix)));
  for (const k of ["gold", "storm", "chain", "power", "armored", "swarm"]) assert.ok(kinds.has(k), k);
  assert.ok(CHALLENGE.waves.some(w => w.wind > 0), "wind");
  assert.equal(levelById("challenge"), CHALLENGE);
  assert.equal(levelById("tempest").num, 7);
  assert.equal(levelById("nope"), null);
});

test("waveAt picks the wave for a time, and holds the last one", () => {
  const l = CHALLENGE;
  assert.equal(waveAt(l, 0), l.waves[0]);
  assert.equal(waveAt(l, l.waves[0].until - 1), l.waves[0]);
  assert.equal(waveAt(l, l.waves[0].until), l.waves[1]);
  assert.equal(waveAt(l, 10 * l.durationMs), l.waves.at(-1));
});

test("stars and grades", () => {
  const l = LEVELS[0];
  assert.equal(starsFor(l, { score: 0 }), 0);
  assert.equal(starsFor(l, { score: l.stars[0] }), 1);
  assert.equal(starsFor(l, { score: l.stars[1] }), 2);
  assert.equal(starsFor(l, { score: l.stars[2] + 1 }), 3);
  assert.equal(gradeFor(3, l.stars[2] * 2, l), "S");
  assert.equal(gradeFor(3, l.stars[2], l), "A");
  assert.equal(gradeFor(1, l.stars[0], l), "C");
  const boss = levelById("tempest");
  assert.equal(starsFor(boss, { score: 1e6, bossDefeated: false }), 0, "boss level needs the boss down");
  assert.equal(starsFor(boss, { score: 10, bossDefeated: true }), 1);
});

test("every level plays to a clean end on phone portrait, phone landscape and tablet", () => {
  for (const l of [...LEVELS, CHALLENGE]) {
    for (const view of [PHONE, PHONE_LAND, TABLET]) {
      const run = newRun(l, 5, view);
      const evs = playOut(run);
      assert.equal(evs.filter(e => e.type === "end").length, 1, `${l.id} ends once`);
      assert.ok(evs.filter(e => e.type === "spawn").length > 10, `${l.id} spawns on ${view.w}x${view.h}`);
      assert.equal(run.targets.length, 0);
    }
  }
});

test("level goals are reachable: a good bot earns at least one star on every level", () => {
  for (const l of LEVELS) {
    let best = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const run = newRun(l, seed);
      const bot = createBot(seed, SKILLS.good);
      let end;
      while (!run.over) {
        const evs = step(run, FRAME);
        for (const [x, y] of bot.decide(run)) tap(run, x, y);
        end = evs.find(e => e.type === "end") ?? end;
      }
      best = Math.max(best, starsFor(l, end.summary));
    }
    assert.ok(best >= 1, `${l.name}: good bot got ${best} stars`);
  }
});
