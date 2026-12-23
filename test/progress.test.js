import test from "node:test";
import assert from "node:assert/strict";
import { emptyProgress, parseProgress, isUnlocked, recordLevel, totalStars, maxStars } from "../public/src/core/progress.js";
import { LEVELS } from "../public/src/core/levels.js";

test("only level 1 is open at first", () => {
  const p = emptyProgress();
  assert.equal(isUnlocked(p, 0), true);
  for (let i = 1; i < LEVELS.length; i++) assert.equal(isUnlocked(p, i), false);
  assert.equal(totalStars(p), 0);
  assert.equal(maxStars(), LEVELS.length * 3);
});

test("one star unlocks the next level; zero stars does not", () => {
  let r = recordLevel(emptyProgress(), LEVELS[0].id, 100, 0);
  assert.equal(r.unlocked, null);
  assert.equal(isUnlocked(r.progress, 1), false);
  r = recordLevel(r.progress, LEVELS[0].id, 9000, 1);
  assert.equal(r.unlocked, LEVELS[1].id);
  assert.equal(r.newBest, true);
  assert.equal(r.newStars, true);
  assert.equal(isUnlocked(r.progress, 1), true);
  const again = recordLevel(r.progress, LEVELS[0].id, 9500, 1);
  assert.equal(again.unlocked, null, "already open");
});

test("best score and stars only go up; plays count", () => {
  let p = recordLevel(emptyProgress(), LEVELS[0].id, 20_000, 3).progress;
  const r = recordLevel(p, LEVELS[0].id, 5_000, 0);
  p = r.progress;
  assert.equal(r.newBest, false);
  assert.deepEqual(p.levels[LEVELS[0].id], { best: 20_000, stars: 3, plays: 2 });
  assert.equal(totalStars(p), 3);
  const orig = emptyProgress();
  recordLevel(orig, LEVELS[0].id, 1, 1);
  assert.deepEqual(orig.levels, {}, "never mutates");
});

test("last level and unknown ids", () => {
  const r = recordLevel(emptyProgress(), LEVELS.at(-1).id, 1, 3);
  assert.equal(r.unlocked, null);
  const u = recordLevel(emptyProgress(), "nope", 1, 3);
  assert.deepEqual(u.progress, emptyProgress());
});

test("operator unlock-all and storage round trip with corrupt data", () => {
  const p = { ...emptyProgress(), unlockAll: true };
  assert.equal(isUnlocked(p, LEVELS.length - 1), true);
  assert.deepEqual(parseProgress(null), emptyProgress());
  assert.deepEqual(parseProgress("garbage"), emptyProgress());
  const raw = JSON.stringify({ unlockAll: "yes", levels: { [LEVELS[0].id]: { best: 100, stars: 9 }, bogus: { best: 5, stars: 1 }, [LEVELS[1].id]: { best: -4 } } });
  const parsed = parseProgress(raw);
  assert.equal(parsed.unlockAll, false);
  assert.deepEqual(Object.keys(parsed.levels), [LEVELS[0].id]);
  assert.equal(parsed.levels[LEVELS[0].id].stars, 3);
});
