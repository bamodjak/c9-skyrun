import test from "node:test";
import assert from "node:assert/strict";
import { S, initialSession, reduce } from "../public/src/core/session.js";
import { COUNTDOWN_MS, KIOSK } from "../public/src/core/config.js";

const go = (s, type, now, extra = {}) => reduce(s, { type, now, ...extra });

test("full loop: attract -> countdown -> playing -> results -> initials -> attract", () => {
  let s = initialSession(0);
  assert.equal(s.state, S.ATTRACT);
  s = go(s, "tap", 100);
  assert.equal(s.state, S.COUNTDOWN);
  assert.equal(s.runNo, 1);
  s = go(s, "tick", 100 + COUNTDOWN_MS - 1);
  assert.equal(s.state, S.COUNTDOWN);
  s = go(s, "tick", 100 + COUNTDOWN_MS);
  assert.equal(s.state, S.PLAYING);
  s = go(s, "runEnded", 80_000, { qualifies: true });
  assert.equal(s.state, S.RESULTS);
  s = go(s, "tap", 80_100); // too soon: protects against a late tap meant for a cloud
  assert.equal(s.state, S.RESULTS);
  s = go(s, "tap", 82_000);
  assert.equal(s.state, S.INITIALS);
  s = go(s, "initialsDone", 85_000);
  assert.equal(s.state, S.ATTRACT);
  assert.equal(s.qualifies, false);
});

test("non-qualifying score goes straight back to attract", () => {
  let s = { ...initialSession(0), state: S.PLAYING, since: 0 };
  s = go(s, "runEnded", 1000, { qualifies: false });
  s = go(s, "tap", 5000);
  assert.equal(s.state, S.ATTRACT);
});

test("walk-away on results: idle timeout resets the booth", () => {
  let s = { ...initialSession(0), state: S.PLAYING };
  s = go(s, "runEnded", 1000, { qualifies: false });
  s = go(s, "tick", 1000 + KIOSK.resultsIdleMs);
  assert.equal(s.state, S.ATTRACT);
});

test("walk-away with a top score: auto-saves under default initials", () => {
  let s = { ...initialSession(0), state: S.PLAYING };
  s = go(s, "runEnded", 1000, { qualifies: true });
  s = go(s, "tick", 1000 + KIOSK.resultsIdleMs);
  assert.equal(s.state, S.INITIALS);
  assert.equal(s.autoSave, true);
  s = go(s, "tick", 1000 + KIOSK.resultsIdleMs + 16);
  assert.equal(s.timedOut, true);
  s = go(s, "initialsDone", 1000 + KIOSK.resultsIdleMs + 20);
  assert.equal(s.state, S.ATTRACT);
  assert.equal(s.timedOut, false);
});

test("initials idle timeout", () => {
  let s = { ...initialSession(0), state: S.RESULTS, since: 0, lastInput: 0, qualifies: true };
  s = go(s, "tap", 2000);
  assert.equal(s.state, S.INITIALS);
  s = go(s, "tap", 3000);
  s = go(s, "tick", 3000 + KIOSK.initialsIdleMs - 1);
  assert.ok(!s.timedOut);
  s = go(s, "tick", 3000 + KIOSK.initialsIdleMs);
  assert.equal(s.timedOut, true);
});

test("abort from any state returns to attract (tablet locked, operator menu)", () => {
  for (const state of Object.values(S)) {
    const s = go({ ...initialSession(0), state, qualifies: true }, "abort", 10);
    assert.equal(s.state, S.ATTRACT);
    assert.equal(s.qualifies, false);
  }
});

test("reducer never mutates its input", () => {
  const s = Object.freeze(initialSession(0));
  assert.doesNotThrow(() => go(s, "tap", 1));
});

test("1000 simulated players cycle cleanly", () => {
  let s = initialSession(0);
  let t = 0;
  for (let i = 0; i < 1000; i++) {
    s = go(s, "tap", (t += 10));
    s = go(s, "tick", (t += COUNTDOWN_MS));
    s = go(s, "runEnded", (t += 75_000), { qualifies: i % 3 === 0 });
    s = go(s, "tap", (t += 2000));
    if (s.state === S.INITIALS) s = go(s, "initialsDone", (t += 3000));
    assert.equal(s.state, S.ATTRACT);
  }
  assert.equal(s.runNo, 1000);
});
