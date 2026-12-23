// Local, offline leaderboard. Pure functions over a plain array; the page
// decides where it is stored (localStorage on the booth device).

import { KIOSK } from "./config.js";

export const STORAGE_KEY = "skyrun.v1.scores";
export const DEFAULT_INITIALS = "FAN";

const BLOCKED = new Set([
  "ASS", "FUK", "FCK", "FUC", "SEX", "KKK", "NIG", "FAG", "CUM", "TIT",
  "DIK", "DIC", "COC", "NAZ", "WTF", "STD", "PIS", "POO", "GAY", "JEW",
]);

export const INITIAL_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** Uppercase A-Z/0-9, exactly 3 chars; blocked or empty input becomes FAN. */
export function sanitizeInitials(input) {
  const s = String(input ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  if (s.length === 0 || BLOCKED.has(s)) return DEFAULT_INITIALS;
  return s.padEnd(3, "-");
}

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
    && typeof e.initials === "string";
}

/** Parse stored JSON; anything corrupt is dropped instead of crashing the booth. */
export function parseScores(raw) {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.filter(isEntry).map(e => ({
      id: String(e.id ?? `${e.ts}-${e.score}`),
      initials: sanitizeInitials(e.initials),
      score: Math.round(e.score),
      ts: e.ts,
      accuracy: Number.isFinite(e.accuracy) ? e.accuracy : 0,
      avgReactionMs: Number.isFinite(e.avgReactionMs) ? e.avgReactionMs : 0,
    })).sort(compare);
  } catch {
    return [];
  }
}

export function serializeScores(entries) {
  return JSON.stringify(entries);
}

/** Return a new array with the entry inserted, sorted, and capped. */
export function insertScore(entries, entry, max = KIOSK.storedScoresMax) {
  const e = { ...entry, initials: sanitizeInitials(entry.initials) };
  return [...entries, e].sort(compare).slice(0, max);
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
 * Would this score make today's board? Zero never qualifies.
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

export function removeDay(entries, day, tzOffsetMin) {
  return entries.filter(e => dayKey(e.ts, tzOffsetMin) !== day);
}

export function toCSV(entries, tzOffsetMin) {
  const rows = [["rank", "initials", "score", "accuracy_pct", "avg_reaction_ms", "day", "timestamp_iso"]];
  [...entries].sort(compare).forEach((e, i) => {
    rows.push([i + 1, e.initials, e.score, e.accuracy, e.avgReactionMs, dayKey(e.ts, tzOffsetMin), new Date(e.ts).toISOString()]);
  });
  return rows.map(r => r.join(",")).join("\n") + "\n";
}
