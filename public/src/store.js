// Booth-device storage: the Challenge leaderboard, level progress and the
// operator settings, all in localStorage, plus live sync to the separate
// leaderboard screen (board.html) via BroadcastChannel and the storage
// event. Works with no network at all.

import { STORAGE_KEY, insertScore, parseScores, serializeScores, removeDay } from "./core/leaderboard.js";
import { PROGRESS_KEY, emptyProgress, parseProgress } from "./core/progress.js";

const CHANNEL = "skyrun";
const SETTINGS_KEY = "skyrun.v1.settings";
const DEFAULT_SETTINGS = { sound: true, music: true, haptics: true, eventName: "" };
let channel = null;
try { channel = new BroadcastChannel(CHANNEL); } catch { /* old browsers: storage event still works */ }

function safeGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

function safeSet(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch { return false; }
}

export function loadScores() {
  return parseScores(safeGet(STORAGE_KEY));
}

export function saveScore(entry) {
  const next = insertScore(loadScores(), entry);
  safeSet(STORAGE_KEY, serializeScores(next));
  channel?.postMessage({ type: "scores", latestId: entry.id });
  return next;
}

export function clearScores(day = null) {
  const next = day ? removeDay(loadScores(), day) : [];
  safeSet(STORAGE_KEY, serializeScores(next));
  channel?.postMessage({ type: "scores", latestId: null });
  return next;
}

/** Subscribe to leaderboard changes made by any tab on this device. */
export function onScoresChanged(fn) {
  channel?.addEventListener("message", e => fn(e.data || {}));
  addEventListener("storage", e => { if (e.key === STORAGE_KEY || e.key === SETTINGS_KEY) fn({ type: "scores" }); });
}

export function loadProgress() {
  return parseProgress(safeGet(PROGRESS_KEY));
}

export function saveProgress(p) {
  safeSet(PROGRESS_KEY, JSON.stringify(p));
}

export function resetProgress() {
  const p = emptyProgress();
  saveProgress(p);
  return p;
}

export function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(safeGet(SETTINGS_KEY)) || {}) };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s) {
  safeSet(SETTINGS_KEY, JSON.stringify(s));
  channel?.postMessage({ type: "settings" });
}
