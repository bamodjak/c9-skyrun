import { COMBO_CALLS, SCORING } from "./config.js";

/** Multiplier for the current streak of consecutive hits. */
export function comboMultiplier(streak) {
  const steps = Math.floor(Math.max(0, streak) / SCORING.comboStep);
  return Math.min(SCORING.comboMax, 1 + steps * SCORING.comboIncrement);
}

/** Announcer line when a streak lands exactly on a milestone, else null. */
export function comboCall(streak) {
  for (const c of COMBO_CALLS) if (c.at === streak) return c.text;
  return null;
}

const BASE = {
  cloud: SCORING.base,
  gold: SCORING.base * SCORING.goldMultiplier,
  swarm: SCORING.swarmBase,
  armored: SCORING.armorBase,
};

/**
 * Points for popping a target.
 * @param {string} kind cloud | gold | swarm | armored | chain
 * @param {number} reactionMs time from spawn to hit
 * @param {number} lifeMs how long the target would have lived
 * @param {number} streak hits in a row BEFORE this one
 * @param {number} [order] 0-based position inside a chain
 */
export function hitPoints(kind, reactionMs, lifeMs, streak, order = 0) {
  const frac = Math.min(1, Math.max(0, reactionMs / lifeMs));
  const speed = Math.round(SCORING.speedBonus * (1 - frac));
  const base = kind === "chain" ? SCORING.chainBase * (order + 1) : (BASE[kind] ?? SCORING.base);
  return Math.round((base + speed) * comboMultiplier(streak));
}

export function createStats() {
  return {
    score: 0,
    hits: 0,
    golds: 0,
    misses: 0,        // taps on empty sky
    stormHits: 0,     // taps on storm clouds (unshielded)
    shielded: 0,      // storms absorbed by a shield
    escaped: 0,       // targets that faded untouched
    streak: 0,
    bestStreak: 0,
    reactionTotal: 0,
    reactionN: 0,
    fastestMs: null,
    chains: 0,
    powers: 0,
    coreHits: 0,
    bossDefeated: false,
  };
}

function addHit(stats, reactionMs) {
  stats.hits += 1;
  stats.streak += 1;
  stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
  if (reactionMs != null) {
    stats.reactionTotal += reactionMs;
    stats.reactionN += 1;
    stats.fastestMs = stats.fastestMs == null ? reactionMs : Math.min(stats.fastestMs, reactionMs);
  }
}

/**
 * Apply one gameplay event to stats. Returns the score delta. Mutates stats.
 * Event types: hit {kind, reactionMs, lifeMs, order?}, crack, power, core,
 * bonus {points}, storm, shielded, miss, escape, bossDown {secondsLeft}.
 */
export function applyEvent(stats, ev) {
  switch (ev.type) {
    case "hit": {
      const pts = hitPoints(ev.kind, ev.reactionMs, ev.lifeMs, stats.streak, ev.order);
      stats.score += pts;
      if (ev.kind === "gold") stats.golds += 1;
      addHit(stats, ev.reactionMs);
      return pts;
    }
    case "crack": {
      const pts = Math.round(SCORING.crackPoints * comboMultiplier(stats.streak));
      stats.score += pts;
      return pts;
    }
    case "power":
      stats.powers += 1;
      stats.score += SCORING.powerPoints;
      addHit(stats, null);
      return SCORING.powerPoints;
    case "core": {
      const pts = Math.round(SCORING.coreHit * comboMultiplier(stats.streak));
      stats.score += pts;
      stats.coreHits += 1;
      addHit(stats, null);
      return pts;
    }
    case "chainDone": {
      const pts = Math.round(SCORING.chainBonusPer * ev.length * comboMultiplier(stats.streak));
      stats.score += pts;
      stats.chains += 1;
      return pts;
    }
    case "bossDown": {
      const pts = SCORING.bossDefeat + SCORING.bossTimeBonus * Math.max(0, Math.floor(ev.secondsLeft));
      stats.score += pts;
      stats.bossDefeated = true;
      return pts;
    }
    case "storm": {
      const before = stats.score;
      stats.score = Math.max(0, stats.score - SCORING.stormPenalty);
      stats.stormHits += 1;
      stats.streak = 0;
      return stats.score - before;
    }
    case "shielded":
      stats.shielded += 1;
      return 0;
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
    avgReactionMs: stats.reactionN ? Math.round(stats.reactionTotal / stats.reactionN) : 0,
    fastestMs: stats.fastestMs == null ? 0 : Math.round(stats.fastestMs),
    bestStreak: stats.bestStreak,
    stormHits: stats.stormHits,
    escaped: stats.escaped,
    chains: stats.chains,
    powers: stats.powers,
    coreHits: stats.coreHits,
    bossDefeated: stats.bossDefeated,
  };
}
