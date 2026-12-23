import test from "node:test";
import assert from "node:assert/strict";
import { comboMultiplier, hitPoints, createStats, applyEvent, summarize } from "../public/src/core/scoring.js";

test("combo multiplier steps every 5 hits and caps at x3", () => {
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(4), 1);
  assert.equal(comboMultiplier(5), 1.5);
  assert.equal(comboMultiplier(10), 2);
  assert.equal(comboMultiplier(20), 3);
  assert.equal(comboMultiplier(500), 3);
  assert.equal(comboMultiplier(-3), 1);
});

test("faster hits score more; gold triples the base", () => {
  const instant = hitPoints("cloud", 0, 1000, 0);
  const late = hitPoints("cloud", 1000, 1000, 0);
  assert.equal(instant, 250);
  assert.equal(late, 100);
  assert.ok(hitPoints("cloud", 300, 1000, 0) > hitPoints("cloud", 600, 1000, 0));
  assert.equal(hitPoints("gold", 1000, 1000, 0), 300);
  assert.equal(hitPoints("cloud", 1000, 1000, 10), 200);
});

test("storm costs points, never below zero, and breaks the streak", () => {
  const s = createStats();
  applyEvent(s, { type: "hit", kind: "cloud", reactionMs: 1000, lifeMs: 1000 });
  assert.equal(s.score, 100);
  assert.equal(s.streak, 1);
  const delta = applyEvent(s, { type: "storm" });
  assert.equal(delta, -100);
  assert.equal(s.score, 0);
  assert.equal(s.streak, 0);
  assert.equal(s.stormHits, 1);
});

test("misses and escapes reset the streak; summary math", () => {
  const s = createStats();
  for (let i = 0; i < 6; i++) applyEvent(s, { type: "hit", kind: "cloud", reactionMs: 400, lifeMs: 1000 });
  assert.equal(s.bestStreak, 6);
  applyEvent(s, { type: "miss" });
  assert.equal(s.streak, 0);
  applyEvent(s, { type: "hit", kind: "gold", reactionMs: 200, lifeMs: 1000 });
  applyEvent(s, { type: "escape" });
  assert.equal(s.streak, 0);
  const sum = summarize(s);
  assert.equal(sum.hits, 7);
  assert.equal(sum.golds, 1);
  assert.equal(sum.accuracy, 88); // 7 hits / 8 taps
  assert.equal(sum.avgReactionMs, Math.round((6 * 400 + 200) / 7));
  assert.equal(sum.fastestMs, 200);
  assert.equal(sum.bestStreak, 6);
  assert.equal(sum.escaped, 1);
});

test("empty run summary has no NaN", () => {
  const sum = summarize(createStats());
  for (const v of Object.values(sum)) assert.ok(Number.isFinite(v));
});
