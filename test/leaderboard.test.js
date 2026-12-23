import test from "node:test";
import assert from "node:assert/strict";
import {
  dayKey, parseScores, serializeScores, insertScore, topScores, qualifies, rankOf, rankForScore, removeDay, toCSV, DEFAULT_NAME,
} from "../public/src/core/leaderboard.js";

const DAY1 = Date.UTC(2027, 2, 18, 15, 0);
const DAY2 = Date.UTC(2027, 2, 19, 15, 0);
const e = (id, score, ts = DAY1, name = "ACE") => ({ id, name, score, ts });

test("dayKey uses the given timezone offset", () => {
  assert.equal(dayKey(DAY1, 0), "2027-03-18");
  assert.equal(dayKey(Date.UTC(2027, 2, 18, 23, 30), -60), "2027-03-19");
  assert.equal(dayKey(Date.UTC(2027, 2, 19, 2, 0), 420), "2027-03-18");
});

test("corrupt storage never crashes the booth", () => {
  assert.deepEqual(parseScores(null), []);
  assert.deepEqual(parseScores("not json"), []);
  assert.deepEqual(parseScores("{\"a\":1}"), []);
  const mixed = JSON.stringify([e("a", 10), { score: "x" }, null, e("b", 30), { name: "ZZZ", score: -5, ts: 1 }]);
  assert.deepEqual(parseScores(mixed).map(x => x.id), ["b", "a"]);
});

test("v1 entries with 3-letter initials load as names", () => {
  const v1 = JSON.stringify([{ id: "x", initials: "AB-", score: 500, ts: DAY1 }, { id: "y", initials: "ASS", score: 400, ts: DAY1 }]);
  const list = parseScores(v1);
  assert.equal(list[0].name, "AB");
  assert.equal(list[1].name, DEFAULT_NAME);
});

test("long names are stored and re-validated on load", () => {
  let list = insertScore([], e("a", 900, DAY1, "sky runner 99"));
  list = insertScore(list, e("b", 800, DAY1, "a very long name indeed"));
  list = insertScore(list, e("c", 700, DAY1, "f u c k"));
  const back = parseScores(serializeScores(list));
  assert.deepEqual(back.map(x => x.name), ["SKY RUNNER 9", "A VERY LONG", DEFAULT_NAME]);
  assert.ok(back.every(x => x.name.length <= 12));
  const tampered = JSON.stringify([{ id: "z", name: "<img src=x>", score: 1, ts: DAY1 }]);
  assert.equal(parseScores(tampered)[0].name, "IMG SRCX");
});

test("sorting: higher score first, earlier time wins ties; capped", () => {
  let list = [];
  list = insertScore(list, e("late", 500, DAY1 + 10));
  list = insertScore(list, e("early", 500, DAY1));
  list = insertScore(list, e("top", 900));
  assert.deepEqual(list.map(x => x.id), ["top", "early", "late"]);
  let big = [];
  for (let i = 0; i < 30; i++) big = insertScore(big, e(String(i), i * 10), 20);
  assert.equal(big.length, 20);
  assert.equal(big[0].score, 290);
});

test("today's board vs all-time; qualifying and ranks", () => {
  let list = [];
  for (let i = 0; i < 10; i++) list = insertScore(list, e(`d1-${i}`, 1000 + i * 100, DAY1));
  list = insertScore(list, e("d2", 50, DAY2));
  assert.equal(topScores(list, 10, { day: "2027-03-19", tzOffsetMin: 0 }).length, 1);
  assert.equal(topScores(list, 10).length, 10);
  assert.equal(qualifies(list, 60, { day: "2027-03-19", tzOffsetMin: 0 }), true);
  assert.equal(qualifies(list, 1000, { day: "2027-03-18", tzOffsetMin: 0 }), false);
  assert.equal(qualifies(list, 1001, { day: "2027-03-18", tzOffsetMin: 0 }), true);
  assert.equal(qualifies([], 0), false, "zero never qualifies");
  const top = topScores(list, 10);
  assert.equal(rankOf(top, top[2].id), 3);
  assert.equal(rankOf(top, "nope"), 0);
  assert.equal(rankForScore(top, 1e9), 1);
  assert.equal(rankForScore(top, 1050), 10);
});

test("clear a day; CSV export quotes safely", () => {
  const list = [e("a", 100, DAY1, "SKY, RUNNER"), e("b", 200, DAY2)];
  assert.deepEqual(removeDay(list, "2027-03-18", 0).map(x => x.id), ["b"]);
  const csv = toCSV(list, 0);
  assert.ok(csv.startsWith("rank,name,score,"));
  assert.ok(csv.includes("\"SKY, RUNNER\""));
  assert.equal(csv.trim().split("\n").length, 3);
});
