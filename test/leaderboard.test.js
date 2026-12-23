import test from "node:test";
import assert from "node:assert/strict";
import {
  sanitizeInitials, dayKey, parseScores, serializeScores, insertScore, topScores,
  qualifies, rankOf, removeDay, toCSV, DEFAULT_INITIALS,
} from "../public/src/core/leaderboard.js";

const DAY1 = Date.UTC(2027, 2, 18, 15, 0); // 2027-03-18 15:00 UTC
const DAY2 = Date.UTC(2027, 2, 19, 15, 0);
const e = (id, score, ts = DAY1, initials = "ABC") => ({ id, initials, score, ts });

test("initials are sanitised to 3 safe characters", () => {
  assert.equal(sanitizeInitials("abc"), "ABC");
  assert.equal(sanitizeInitials("a1"), "A1-");
  assert.equal(sanitizeInitials("<script>"), "SCR");
  assert.equal(sanitizeInitials(""), DEFAULT_INITIALS);
  assert.equal(sanitizeInitials(null), DEFAULT_INITIALS);
  assert.equal(sanitizeInitials("ass"), DEFAULT_INITIALS);
  assert.equal(sanitizeInitials("kkk"), DEFAULT_INITIALS);
  assert.equal(sanitizeInitials("C9!"), "C9-");
});

test("dayKey uses the given timezone offset", () => {
  assert.equal(dayKey(DAY1, 0), "2027-03-18");
  assert.equal(dayKey(Date.UTC(2027, 2, 18, 23, 30), 0), "2027-03-18");
  assert.equal(dayKey(Date.UTC(2027, 2, 18, 23, 30), -60), "2027-03-19"); // UTC+1
  assert.equal(dayKey(Date.UTC(2027, 2, 19, 2, 0), 420), "2027-03-18");  // UTC-7 (PDT)
});

test("corrupt storage never crashes the booth", () => {
  assert.deepEqual(parseScores(null), []);
  assert.deepEqual(parseScores("not json"), []);
  assert.deepEqual(parseScores("{\"a\":1}"), []);
  const mixed = JSON.stringify([e("a", 10), { score: "x" }, null, e("b", 30), { initials: "ZZZ", score: -5, ts: 1 }]);
  const parsed = parseScores(mixed);
  assert.deepEqual(parsed.map(x => x.id), ["b", "a"]);
});

test("round trip through storage keeps order", () => {
  let list = [];
  list = insertScore(list, e("a", 500));
  list = insertScore(list, e("b", 900));
  list = insertScore(list, e("c", 700));
  assert.deepEqual(parseScores(serializeScores(list)).map(x => x.id), ["b", "c", "a"]);
});

test("ties go to whoever set the score first", () => {
  let list = [];
  list = insertScore(list, e("late", 500, DAY1 + 1000));
  list = insertScore(list, e("early", 500, DAY1));
  assert.deepEqual(list.map(x => x.id), ["early", "late"]);
});

test("insertScore caps storage", () => {
  let list = [];
  for (let i = 0; i < 30; i++) list = insertScore(list, e("s" + i, i * 10), 20);
  assert.equal(list.length, 20);
  assert.equal(list[0].score, 290);
  assert.equal(list.at(-1).score, 100);
});

test("daily board vs all-time board", () => {
  const list = [e("y1", 1000, DAY1), e("t1", 300, DAY2), e("t2", 800, DAY2)];
  assert.deepEqual(topScores(list, 10, { day: "2027-03-19", tzOffsetMin: 0 }).map(x => x.id), ["t2", "t1"]);
  assert.deepEqual(topScores(list, 2).map(x => x.id), ["y1", "t2"]);
  assert.deepEqual(removeDay(list, "2027-03-18", 0).map(x => x.id), ["t1", "t2"]);
});

test("qualifies: open board, full board, zero score", () => {
  const opts = { day: "2027-03-18", n: 3, tzOffsetMin: 0 };
  assert.equal(qualifies([], 10, opts), true);
  assert.equal(qualifies([], 0, opts), false);
  const full = [e("a", 100), e("b", 200), e("c", 300)];
  assert.equal(qualifies(full, 100, opts), false);
  assert.equal(qualifies(full, 101, opts), true);
  // yesterday's big scores don't block today's board
  assert.equal(qualifies(full, 5, { ...opts, day: "2027-03-19" }), true);
});

test("rankOf and CSV export", () => {
  const list = insertScore(insertScore([], e("a", 100)), e("b", 200));
  assert.equal(rankOf(list, "b"), 1);
  assert.equal(rankOf(list, "a"), 2);
  assert.equal(rankOf(list, "zz"), 0);
  const csv = toCSV(list, 0).trim().split("\n");
  assert.equal(csv[0], "rank,initials,score,accuracy_pct,avg_reaction_ms,day,timestamp_iso");
  assert.ok(csv[1].startsWith("1,ABC,200,"));
  assert.equal(csv.length, 3);
});
