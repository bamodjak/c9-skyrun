// SkyRun tuning. Everything that shapes a run lives here so the booth
// operator (or a test) can reason about the whole game from one file.

export const ROUND_MS = 75_000;
export const COUNTDOWN_MS = 3_000;

/** Phases of a run. `until` is the elapsed time (ms) at which the phase ends. */
export const PHASES = Object.freeze([
  Object.freeze({
    id: "liftoff", name: "Lift-off", until: 20_000,
    spawnEvery: 720, maxActive: 3, life: 1700, radius: 64,
    goldChance: 0.06, stormChance: 0.0, drift: 0,
  }),
  Object.freeze({
    id: "jetstream", name: "Jet Stream", until: 50_000,
    spawnEvery: 540, maxActive: 4, life: 1250, radius: 52,
    goldChance: 0.08, stormChance: 0.14, drift: 40,
  }),
  Object.freeze({
    id: "storm", name: "Storm Front", until: ROUND_MS,
    spawnEvery: 430, maxActive: 5, life: 950, radius: 44,
    goldChance: 0.1, stormChance: 0.26, drift: 95,
  }),
]);

export const SCORING = Object.freeze({
  base: 100,
  speedBonus: 150,        // extra points for an instant hit, falling to 0 at end of life
  goldMultiplier: 3,
  stormPenalty: 250,
  comboStep: 5,           // every N hits in a row ...
  comboIncrement: 0.5,    // ... adds this much to the multiplier
  comboMax: 3,
});

/** Extra hit radius for fingers, in playfield pixels at scale 1. */
export const TOUCH_SLOP = 16;

/** Booth timers. */
export const KIOSK = Object.freeze({
  resultsIdleMs: 15_000,   // results screen returns to attract after this
  initialsIdleMs: 25_000,  // initials auto-save as FAN after this
  attractDemoAfterMs: 2_500,
  leaderboardSize: 10,
  storedScoresMax: 500,
});

export const RANKS = Object.freeze([
  Object.freeze({ min: 0, title: "Drizzle" }),
  Object.freeze({ min: 8_000, title: "Cumulus" }),
  Object.freeze({ min: 20_000, title: "Jet Stream" }),
  Object.freeze({ min: 35_000, title: "Stratosphere" }),
  Object.freeze({ min: 55_000, title: "Cloud Nine" }),
]);

export function phaseAt(elapsedMs) {
  for (const p of PHASES) if (elapsedMs < p.until) return p;
  return PHASES[PHASES.length - 1];
}

export function rankFor(score) {
  let r = RANKS[0];
  for (const x of RANKS) if (score >= x.min) r = x;
  return r;
}
