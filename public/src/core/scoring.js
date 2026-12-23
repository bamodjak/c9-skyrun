import { SCORING } from "./config.js";

/** Multiplier for the current streak of consecutive hits. */
export function comboMultiplier(streak) {
  const steps = Math.floor(Math.max(0, streak) / SCORING.comboStep);
  return Math.min(SCORING.comboMax, 1 + steps * SCORING.comboIncrement);
}

/**
 * Points for hitting a target.
 * @param {"cloud"|"gold"} kind
 * @param {number} reactionMs time from spawn to hit
 * @param {number} lifeMs how long the target would have lived
 * @param {number} streak hits in a row BEFORE this one
 */
export function hitPoints(kind, reactionMs, lifeMs, streak) {
  const frac = Math.min(1, Math.max(0, reactionMs / lifeMs));
  const speed = Math.round(SCORING.speedBonus * (1 - frac));
  const base = SCORING.base * (kind === "gold" ? SCORING.goldMultiplier : 1);
  return Math.round((base + speed) * comboMultiplier(streak));
}

export function createStats() {
  return {
    score: 0,
    hits: 0,
    golds: 0,
    misses: 0,        // taps on empty sky
    stormHits: 0,     // taps on storm clouds
    escaped: 0,       // clouds that faded untouched
    streak: 0,
    bestStreak: 0,
    reactionTotal: 0,
    fastestMs: null,
  };
}

/** Apply one gameplay event to stats. Returns the score delta. Mutates stats. */
export function applyEvent(stats, ev) {
  switch (ev.type) {
    case "hit": {
      const pts = hitPoints(ev.kind, ev.reactionMs, ev.lifeMs, stats.streak);
      stats.score += pts;
      stats.hits += 1;
      if (ev.kind === "gold") stats.golds += 1;
      stats.streak += 1;
      stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
      stats.reactionTotal += ev.reactionMs;
      stats.fastestMs = stats.fastestMs == null ? ev.reactionMs : Math.min(stats.fastestMs, ev.reactionMs);
      return pts;
    }
    case "storm": {
      const before = stats.score;
      stats.score = Math.max(0, stats.score - SCORING.stormPenalty);
      stats.stormHits += 1;
      stats.streak = 0;
      return stats.score - before;
    }
    case "miss":
      stats.misses += 1;
      stats.streak = 0;
      return 0;
    case "escape":
      stats.escaped += 1;
      stats.streak = 0;
      return 0;
    default:
      return 0;
  }
}

export function summarize(stats) {
  const taps = stats.hits + stats.misses + stats.stormHits;
  return {
    score: stats.score,
    hits: stats.hits,
    golds: stats.golds,
    accuracy: taps ? Math.round((stats.hits / taps) * 100) : 0,
    avgReactionMs: stats.hits ? Math.round(stats.reactionTotal / stats.hits) : 0,
    fastestMs: stats.fastestMs == null ? 0 : Math.round(stats.fastestMs),
    bestStreak: stats.bestStreak,
    stormHits: stats.stormHits,
    escaped: stats.escaped,
  };
}
