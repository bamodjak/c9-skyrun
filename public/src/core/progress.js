// Level progress saved on the device: best score and stars per level, plus
// the operator's "unlock all" switch. Pure functions over a plain object.

import { LEVELS } from "./levels.js";

export const PROGRESS_KEY = "skyrun.v2.progress";

export function emptyProgress() {
  return { levels: {}, unlockAll: false };
}

/** Parse stored JSON; unknown levels and bad values are dropped. */
export function parseProgress(raw) {
  const p = emptyProgress();
  if (!raw) return p;
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object") return p;
    p.unlockAll = data.unlockAll === true;
    for (const l of LEVELS) {
      const e = data.levels?.[l.id];
      if (!e || !Number.isFinite(e.best) || e.best < 0) continue;
      const stars = Number.isInteger(e.stars) ? Math.max(0, Math.min(3, e.stars)) : 0;
      p.levels[l.id] = { best: Math.round(e.best), stars, plays: Number.isInteger(e.plays) ? e.plays : 1 };
    }
  } catch { /* corrupt: start fresh */ }
  return p;
}

/** Level n (0-based index) is open when it is the first, or the one before has a star. */
export function isUnlocked(progress, index) {
  if (index <= 0 || progress.unlockAll) return true;
  const prev = LEVELS[index - 1];
  return !!prev && (progress.levels[prev.id]?.stars ?? 0) >= 1;
}

/**
 * Record a finished level. Returns {progress, newBest, newStars, unlocked}
 * where unlocked is the id of a level this result opened (or null).
 */
export function recordLevel(progress, levelId, score, stars) {
  const index = LEVELS.findIndex(l => l.id === levelId);
  if (index < 0) return { progress, newBest: false, newStars: false, unlocked: null };
  const before = progress.levels[levelId] || { best: 0, stars: 0, plays: 0 };
  const wasOpen = isUnlocked(progress, index + 1);
  const next = {
    ...progress,
    levels: {
      ...progress.levels,
      [levelId]: { best: Math.max(before.best, score), stars: Math.max(before.stars, stars), plays: before.plays + 1 },
    },
  };
  const opened = index + 1 < LEVELS.length && !wasOpen && isUnlocked(next, index + 1) ? LEVELS[index + 1].id : null;
  return { progress: next, newBest: score > before.best, newStars: stars > before.stars, unlocked: opened };
}

export function totalStars(progress) {
  let n = 0;
  for (const l of LEVELS) n += progress.levels[l.id]?.stars ?? 0;
  return n;
}

export const maxStars = () => LEVELS.length * 3;
