// SkyRun tuning shared by every mode. Level-specific tuning (waves, star
// goals, mechanics) lives in levels.js.

export const COUNTDOWN_MS = 2_400; // three beats: 3, 2, 1

export const SCORING = Object.freeze({
  base: 100,               // a plain cloud
  speedBonus: 150,         // extra points for an instant hit, falling to 0 at end of life
  goldMultiplier: 3,
  swarmBase: 60,           // tiny parade puffs
  chainBase: 70,           // chain cloud, times its position in the chain
  chainBonusPer: 150,      // completing a chain: this times the chain length
  armorBase: 220,          // breaking an armored cloud (after its cracks)
  crackPoints: 40,         // each crack before the last tap
  powerPoints: 50,
  coreHit: 400,            // boss weak spot
  bossDefeat: 5_000,       // plus bossTimeBonus per second left
  bossTimeBonus: 100,
  stormPenalty: 250,
  comboStep: 5,            // every N hits in a row ...
  comboIncrement: 0.5,     // ... adds this much to the multiplier
  comboMax: 4,
});

/** Streak milestones the announcer calls out. */
export const COMBO_CALLS = Object.freeze([
  Object.freeze({ at: 10, text: "Nice!" }),
  Object.freeze({ at: 20, text: "Great!" }),
  Object.freeze({ at: 30, text: "Sky high!" }),
  Object.freeze({ at: 45, text: "Cloud nine!" }),
  Object.freeze({ at: 60, text: "Unstoppable!" }),
]);

export const POWERS = Object.freeze({
  slow: Object.freeze({ id: "slow", name: "Slow-time", ms: 5_000, factor: 0.45 }),
  magnet: Object.freeze({ id: "magnet", name: "Magnet", ms: 6_000, radius: 150 }),
  shield: Object.freeze({ id: "shield", name: "Shield", ms: 12_000 }),
});

/** Extra hit radius for fingers, in playfield pixels at scale 1. */
export const TOUCH_SLOP = 16;

/** Booth timers. */
export const KIOSK = Object.freeze({
  resultsIdleMs: 15_000,   // results screen moves on after this
  nameIdleMs: 30_000,      // name entry auto-saves (as typed, or FAN) after this
  levelsIdleMs: 45_000,    // level select returns to the title after this
  pausedIdleMs: 30_000,    // a paused run nobody resumes is dropped
  attractDemoAfterMs: 2_500,
  leaderboardSize: 10,
  storedScoresMax: 500,
});

export const RANKS = Object.freeze([
  Object.freeze({ min: 0, title: "Drizzle" }),
  Object.freeze({ min: 12_000, title: "Cumulus" }),
  Object.freeze({ min: 28_000, title: "Jet Stream" }),
  Object.freeze({ min: 48_000, title: "Stratosphere" }),
  Object.freeze({ min: 72_000, title: "Cloud Nine" }),
]);

export function rankFor(score) {
  let r = RANKS[0];
  for (const x of RANKS) if (score >= x.min) r = x;
  return r;
}
