import test from "node:test";
import assert from "node:assert/strict";
import { S, MODE, initialSession, reduce } from "../public/src/core/session.js";
import { COUNTDOWN_MS, KIOSK } from "../public/src/core/config.js";

const go = (s, type, now, extra = {}) => reduce(s, { type, now, ...extra });

test("Challenge loop: attract -> countdown -> playing -> results -> name -> attract", () => {
  let s = initialSession(0);
  s = go(s, "tap", 100);
  assert.equal(s.state, S.COUNTDOWN);
  assert.equal(s.mode, MODE.CHALLENGE);
  assert.equal(s.runNo, 1);
  s = go(s, "tick", 100 + COUNTDOWN_MS - 1);
  assert.equal(s.state, S.COUNTDOWN);
  s = go(s, "tick", 100 + COUNTDOWN_MS);
  assert.equal(s.state, S.PLAYING);
  s = go(s, "runEnded", 80_000, { qualifies: true });
  assert.equal(s.state, S.RESULTS);
  s = go(s, "tap", 80_100);
  assert.equal(s.state, S.RESULTS, "late tap meant for a cloud is ignored");
  s = go(s, "tap", 82_000);
  assert.equal(s.state, S.NAME);
  s = go(s, "nameDone", 85_000);
  assert.equal(s.state, S.ATTRACT);
  assert.equal(s.qualifies, false);
});

test("non-qualifying Challenge goes straight back to attract; idle results too", () => {
  let s = { ...initialSession(0), state: S.PLAYING };
  s = go(s, "runEnded", 1000, { qualifies: false });
  assert.equal(go(s, "tap", 5000).state, S.ATTRACT);
  assert.equal(go(s, "tick", 1000 + KIOSK.resultsIdleMs).state, S.ATTRACT);
});

test("walk-away with a top score auto-saves under the default name", () => {
  let s = { ...initialSession(0), state: S.PLAYING };
  s = go(s, "runEnded", 1000, { qualifies: true });
  s = go(s, "tick", 1000 + KIOSK.resultsIdleMs);
  assert.equal(s.state, S.NAME);
  assert.equal(s.autoSave, true);
  s = go(s, "tick", 1000 + KIOSK.resultsIdleMs + 16);
  assert.equal(s.timedOut, true);
});

test("name entry idle timeout; typing keeps it alive", () => {
  let s = { ...initialSession(0), state: S.NAME, since: 0, lastInput: 0 };
  s = go(s, "tap", 20_000);
  s = go(s, "tick", 20_000 + KIOSK.nameIdleMs - 1);
  assert.ok(!s.timedOut);
  s = go(s, "tick", 20_000 + KIOSK.nameIdleMs);
  assert.ok(s.timedOut);
});

test("levels: open, start, results -> retry / next / back to the level list", () => {
  let s = go(initialSession(0), "openLevels", 10);
  assert.equal(s.state, S.LEVELS);
  s = go(s, "startLevel", 20, { levelId: "crosswind" });
  assert.equal(s.state, S.COUNTDOWN);
  assert.equal(s.mode, MODE.LEVEL);
  assert.equal(s.levelId, "crosswind");
  s = go(s, "tick", 20 + COUNTDOWN_MS);
  s = go(s, "runEnded", 50_000, { qualifies: true });
  assert.equal(s.state, S.RESULTS);
  assert.equal(s.qualifies, false, "levels never go to the leaderboard");
  assert.equal(go(s, "retry", 50_100, { levelId: "crosswind" }).state, S.RESULTS, "too soon");
  const retry = go(s, "retry", 52_000, { levelId: "crosswind" });
  assert.equal(retry.state, S.COUNTDOWN);
  assert.equal(retry.runNo, s.runNo + 1);
  const next = go(s, "next", 52_000, { levelId: "chain-reaction" });
  assert.equal(next.levelId, "chain-reaction");
  assert.equal(go(s, "tap", 52_000).state, S.LEVELS);
  assert.equal(go(s, "tick", 50_000 + KIOSK.resultsIdleMs).state, S.LEVELS);
});

test("level list: back and idle both return to attract", () => {
  const s = go(initialSession(0), "openLevels", 0);
  assert.equal(go(s, "back", 5).state, S.ATTRACT);
  assert.equal(go(s, "tick", KIOSK.levelsIdleMs - 1).state, S.LEVELS);
  assert.equal(go(s, "tick", KIOSK.levelsIdleMs).state, S.ATTRACT);
});

test("pause and resume a run; a forgotten pause resets the booth", () => {
  let s = { ...initialSession(0), state: S.PLAYING, since: 0, mode: MODE.CHALLENGE };
  s = go(s, "pause", 10_000);
  assert.equal(s.state, S.PAUSED);
  assert.equal(go(s, "resume", 12_000).state, S.PLAYING);
  assert.equal(go(s, "quit", 12_000).state, S.ATTRACT);
  assert.equal(go(s, "tick", 10_000 + KIOSK.pausedIdleMs).state, S.ATTRACT);
  const lvl = go({ ...s, mode: MODE.LEVEL }, "quit", 12_000);
  assert.equal(lvl.state, S.LEVELS, "quitting a level returns to the list");
});

test("pausing the countdown keeps the beats left", () => {
  let s = go(initialSession(0), "tap", 0);
  s = go(s, "pause", 1000);
  assert.equal(s.pausedLeft, COUNTDOWN_MS - 1000);
  s = go(s, "resume", 9000);
  assert.equal(s.state, S.COUNTDOWN);
  assert.equal(go(s, "tick", 9000 + COUNTDOWN_MS - 1000 - 1).state, S.COUNTDOWN);
  assert.equal(go(s, "tick", 9000 + COUNTDOWN_MS - 1000).state, S.PLAYING);
});

test("abort from anywhere returns to attract and clears the mode", () => {
  for (const state of Object.values(S)) {
    const s = go({ ...initialSession(0), state, mode: MODE.LEVEL, levelId: "tempest" }, "abort", 5);
    assert.equal(s.state, S.ATTRACT);
    assert.equal(s.mode, MODE.CHALLENGE);
  }
});

test("1,000 simulated players always end back on attract (clean booth reset)", () => {
  let s = initialSession(0), now = 0;
  for (let i = 0; i < 1000; i++) {
    s = go(s, "tap", (now += 100));
    if (i % 7 === 0) { s = go(s, "pause", (now += 500)); s = go(s, "resume", (now += 500)); }
    s = go(s, "tick", (now += COUNTDOWN_MS + 10));
    assert.equal(s.state, S.PLAYING);
    s = go(s, "runEnded", (now += 75_000), { qualifies: i % 3 === 0 });
    if (i % 2) s = go(s, "tap", (now += 2000));
    else s = go(s, "tick", (now += KIOSK.resultsIdleMs));
    if (s.state === S.NAME) s = go(s, "nameDone", (now += 3000));
    assert.equal(s.state, S.ATTRACT, `player ${i}`);
  }
  assert.equal(s.runNo, 1000);
});
