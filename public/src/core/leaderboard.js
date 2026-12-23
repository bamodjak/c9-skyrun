// Local, offline leaderboard for the booth Challenge. Pure functions over a
// plain array; the page decides where it is stored (localStorage).

import { KIOSK } from "./config.js";
import { DEFAULT_NAME, validateName } from "./names.js";

// v1 key kept on purpose: scores from a v1 booth carry over (3-letter
// initials are valid names).
export const STORAGE_KEY = "skyrun.v1.scores";
export { DEFAULT_NAME };

/**
 * Local calendar day for a timestamp, e.g. "2027-03-18".
 * @param {number} ts epoch ms
 * @param {number} [tzOffsetMin] minutes as returned by Date#getTimezoneOffset
 */
export function dayKey(ts, tzOffsetMin = new Date(ts).getTimezoneOffset()) {
  const d = new Date(ts - tzOffsetMin * 60_000);
  return d.toISOString().slice(0, 10);
}

function compare(a, b) {
  return b.score - a.score || a.ts - b.ts;
}

function isEntry(e) {
  return e && typeof e === "object"
    && Number.isFinite(e.score) && e.score >= 0
    && Number.isFinite(e.ts)
    && (typeof e.name === "string" || typeof e.initials === "string");
}

const num = v => (Number.isFinite(v) ? v : 0);

/** A stored entry in its current shape; the name is always re-validated. */
export function normalizeEntry(e) {
  return {
    id: String(e.id ?? `${e.ts}-${e.score}`),
    name: validateName(e.name ?? String(e.initials).replace(/-+$/, "")).name,
    score: Math.round(e.score),
    ts: e.ts,
    accuracy: num(e.accuracy),
    avgReactionMs: num(e.avgReactionMs),
    bestStreak: num(e.bestStreak),
  };
}

/** Parse stored JSON; anything corrupt is dropped instead of crashing the booth. */
export function parseScores(raw) {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(isEntry).map(normalizeEntry).sort(compare);
  } catch {
    return [];
  }
}

export function serializeScores(entries) {
  return JSON.stringify(entries);
}

/** Return a new array with the entry inserted, sorted, and capped. */
export function insertScore(entries, entry, max = KIOSK.storedScoresMax) {
  return [...entries, normalizeEntry(entry)].sort(compare).slice(0, max);
}

/**
 * Top n, optionally for one day.
 * @param {Array<object>} entries
 * @param {number} [n]
 * @param {{day?: string|null, tzOffsetMin?: number}} [opts]
 */
export function topScores(entries, n = KIOSK.leaderboardSize, { day = null, tzOffsetMin = undefined } = {}) {
  const list = day ? entries.filter(e => dayKey(e.ts, tzOffsetMin) === day) : entries;
  return [...list].sort(compare).slice(0, n);
}

/**
 * Would this score make the day's board? Zero never qualifies.
 * @param {Array<object>} entries
 * @param {number} score
 * @param {{day?: string|null, n?: number, tzOffsetMin?: number}} [opts]
 */
export function qualifies(entries, score, { day = null, n = KIOSK.leaderboardSize, tzOffsetMin = undefined } = {}) {
  if (!(score > 0)) return false;
  const top = topScores(entries, n, { day, tzOffsetMin });
  return top.length < n || score > top[top.length - 1].score;
}

/** 1-based rank of an entry id within a list, or 0. */
export function rankOf(list, id) {
  const i = list.findIndex(e => e.id === id);
  return i < 0 ? 0 : i + 1;
}

/** Rank a score would get on a list (1-based), without inserting it. */
export function rankForScore(list, score) {
  let r = 1;
  for (const e of list) if (e.score >= score) r++;
  return r;
}

export function removeDay(entries, day, tzOffsetMin) {
  return entries.filter(e => dayKey(e.ts, tzOffsetMin) !== day);
}

const csvCell = v => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, "\"\"")}"` : String(v));

export function toCSV(entries, tzOffsetMin) {
  const rows = [["rank", "name", "score", "accuracy_pct", "avg_reaction_ms", "best_streak", "day", "timestamp_iso"]];
  [...entries].sort(compare).forEach((e, i) => {
    rows.push([i + 1, e.name, e.score, e.accuracy, e.avgReactionMs, e.bestStreak ?? 0, dayKey(e.ts, tzOffsetMin), new Date(e.ts).toISOString()]);
  });
  return rows.map(r => r.map(csvCell).join(",")).join("\n") + "\n";
}
