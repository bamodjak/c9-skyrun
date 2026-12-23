import test from "node:test";
import assert from "node:assert/strict";
import { comboMultiplier, comboCall, hitPoints, createStats, applyEvent, summarize } from "../public/src/core/scoring.js";
import { SCORING, COMBO_CALLS, rankFor, RANKS } from "../public/src/core/config.js";

test("combo multiplier steps every 5 hits and caps", () => {
  assert.equal(comboMultiplier(0), 1);
  assert.equal(comboMultiplier(4), 1);
  assert.equal(comboMultiplier(5), 1.5);
  assert.equal(comboMultiplier(10), 2);
  assert.equal(comboMultiplier(1000), SCORING.comboMax);
  assert.equal(comboMultiplier(-3), 1);
});

test("announcer calls each milestone once, in order", () => {
  const calls = [];
  for (let s = 0; s <= 100; s++) if (comboCall(s)) calls.push(comboCall(s));
  assert.deepEqual(calls, COMBO_CALLS.map(c => c.text));
  assert.equal(comboCall(11), null);
});

test("faster hits score more; gold triples the base; chain grows with order", () => {
  assert.equal(hitPoints("cloud", 0, 1000, 0), 250);
  assert.equal(hitPoints("cloud", 1000, 1000, 0), 100);
  assert.ok(hitPoints("cloud", 200, 1000, 0) > hitPoints("cloud", 800, 1000, 0));
  assert.equal(hitPoints("gold", 1000, 1000, 0), 300);
  assert.equal(hitPoints("cloud", 1000, 1000, 10), 200);
  assert.ok(hitPoints("chain", 500, 1000, 0, 2) > hitPoints("chain", 500, 1000, 0, 0));
  assert.ok(hitPoints("swarm", 0, 1000, 0) < hitPoints("cloud", 0, 1000, 0));
});

test("event bookkeeping: streaks, storms floor at zero, misses, escapes", () => {
  const s = createStats();
  for (let i = 0; i < 6; i++) applyEvent(s, { type: "hit", kind: "cloud", reactionMs: 300, lifeMs: 1000 });
  assert.equal(s.streak, 6);
  assert.equal(s.bestStreak, 6);
  applyEvent(s, { type: "miss" });
  assert.equal(s.streak, 0);
  const fresh = createStats();
  assert.equal(applyEvent(fresh, { type: "storm" }), 0, "score never goes negative");
  assert.equal(fresh.score, 0);
  applyEvent(s, { type: "escape" });
  assert.equal(s.escaped, 1);
  const before = s.score;
  applyEvent(s, { type: "shielded" });
  assert.equal(s.score, before);
});

test("bonuses: chain, power, boss core and boss defeat", () => {
  const s = createStats();
  assert.equal(applyEvent(s, { type: "chainDone", length: 4 }), SCORING.chainBonusPer * 4);
  assert.equal(applyEvent(s, { type: "power" }), SCORING.powerPoints);
  assert.equal(s.streak, 1, "power counts toward the streak");
  assert.ok(applyEvent(s, { type: "core" }) >= SCORING.coreHit);
  assert.equal(applyEvent(s, { type: "bossDown", secondsLeft: 12.7 }), SCORING.bossDefeat + 12 * SCORING.bossTimeBonus);
  assert.ok(s.bossDefeated);
  assert.ok(applyEvent(s, { type: "crack" }) > 0);
});

test("summary: accuracy, reaction stats", () => {
  const s = createStats();
  applyEvent(s, { type: "hit", kind: "cloud", reactionMs: 300, lifeMs: 1000 });
  applyEvent(s, { type: "hit", kind: "gold", reactionMs: 500, lifeMs: 1000 });
  applyEvent(s, { type: "miss" });
  applyEvent(s, { type: "storm" });
  const sum = summarize(s);
  assert.equal(sum.accuracy, 50);
  assert.equal(sum.avgReactionMs, 400);
  assert.equal(sum.fastestMs, 300);
  assert.equal(sum.golds, 1);
  assert.equal(summarize(createStats()).accuracy, 0);
});

test("ranks are ordered", () => {
  assert.equal(rankFor(0).title, RANKS[0].title);
  assert.equal(rankFor(1e9).title, RANKS.at(-1).title);
  for (let i = 1; i < RANKS.length; i++) assert.ok(RANKS[i].min > RANKS[i - 1].min);
});
