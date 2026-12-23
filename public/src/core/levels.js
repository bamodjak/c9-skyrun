// The sky levels and the booth Challenge, as plain data. Each level adds
// one mechanic on top of the same single verb (tap), the Challenge strings
// them together in four short phases. Star goals were calibrated with
// tools/sim.mjs (bots of three skill levels over many seeds).
//
// Wave fields:
//   until        elapsed ms at which the wave ends
//   spawnEvery   ms between spawn attempts (x0.8 .. x1.2 jitter)
//   maxActive    live targets cap (a chain or a swarm counts as one spawn)
//   life         ms a target lives before it escapes
//   radius       target radius at scale 1
//   drift        random drift speed, px/s at scale 1
//   mix          spawn weights per kind
//   wind         gust strength px/s (0 = calm), gustEvery ms between gusts
//   chainLen     clouds per chain, armorHp taps per armored cloud
//   swarmSize    puffs per swarm stream

const wave = w => Object.freeze({
  drift: 0, wind: 0, gustEvery: 6_000, chainLen: 3, armorHp: 3, swarmSize: 6,
  ...w, mix: Object.freeze({ cloud: 1, ...w.mix }),
});

export const LEVELS = Object.freeze([
  Object.freeze({
    id: "first-light", num: 1, name: "First Light", sky: "dawn", music: "dawn",
    tagline: "Tap clouds fast. Gold is worth triple.",
    mechanic: "basics", durationMs: 40_000, stars: [7_000, 13_000, 20_000],
    waves: [
      wave({ until: 15_000, spawnEvery: 700, maxActive: 3, life: 1_900, radius: 66, mix: { gold: 0.08 } }),
      wave({ until: 40_000, spawnEvery: 560, maxActive: 4, life: 1_500, radius: 58, drift: 25, mix: { gold: 0.12 } }),
    ],
  }),
  Object.freeze({
    id: "crosswind", num: 2, name: "Crosswind", sky: "day", music: "breeze",
    tagline: "Gusts push the sky around. Watch the arrow.",
    mechanic: "wind", durationMs: 45_000, stars: [8_000, 15_000, 21_000],
    waves: [
      wave({ until: 20_000, spawnEvery: 620, maxActive: 4, life: 1_800, radius: 58, drift: 20, wind: 170, gustEvery: 5_000, mix: { gold: 0.1 } }),
      wave({ until: 45_000, spawnEvery: 520, maxActive: 5, life: 1_600, radius: 54, drift: 30, wind: 260, gustEvery: 4_000, mix: { gold: 0.12, storm: 0.1 } }),
    ],
  }),
  Object.freeze({
    id: "chain-reaction", num: 3, name: "Chain Reaction", sky: "noon", music: "chain",
    tagline: "Numbered clouds: tap 1, 2, 3 in order for a chain bonus.",
    mechanic: "chain", durationMs: 45_000, stars: [13_000, 26_000, 42_000],
    waves: [
      wave({ until: 18_000, spawnEvery: 900, maxActive: 4, life: 2_600, radius: 56, chainLen: 3, mix: { chain: 0.45, gold: 0.06 } }),
      wave({ until: 45_000, spawnEvery: 760, maxActive: 6, life: 2_400, radius: 52, drift: 20, chainLen: 4, mix: { chain: 0.5, gold: 0.08, storm: 0.1 } }),
    ],
  }),
  Object.freeze({
    id: "power-surge", num: 4, name: "Power Surge", sky: "sunset", music: "surge",
    tagline: "Grab bubbles: Slow-time, Magnet, Shield.",
    mechanic: "power", durationMs: 50_000, stars: [8_000, 15_000, 21_000],
    waves: [
      wave({ until: 20_000, spawnEvery: 540, maxActive: 5, life: 1_500, radius: 54, drift: 30, mix: { gold: 0.1, storm: 0.14, power: 0.08 } }),
      wave({ until: 50_000, spawnEvery: 440, maxActive: 6, life: 1_250, radius: 48, drift: 60, mix: { gold: 0.12, storm: 0.22, power: 0.07 } }),
    ],
  }),
  Object.freeze({
    id: "thunderheads", num: 5, name: "Thunderheads", sky: "dusk", music: "thunder",
    tagline: "Armored clouds take three taps. Storms everywhere.",
    mechanic: "armor", durationMs: 50_000, stars: [9_000, 19_000, 28_000],
    waves: [
      wave({ until: 20_000, spawnEvery: 600, maxActive: 5, life: 2_200, radius: 56, drift: 20, armorHp: 3, mix: { armored: 0.3, storm: 0.18, gold: 0.06 } }),
      wave({ until: 50_000, spawnEvery: 500, maxActive: 6, life: 2_000, radius: 52, drift: 45, armorHp: 3, mix: { armored: 0.32, storm: 0.26, gold: 0.08, power: 0.04 } }),
    ],
  }),
  Object.freeze({
    id: "night-parade", num: 6, name: "Night Parade", sky: "night", music: "parade",
    tagline: "Swarms of tiny puffs stream past. Sweep them up.",
    mechanic: "swarm", durationMs: 45_000, stars: [10_000, 22_000, 35_000],
    waves: [
      wave({ until: 18_000, spawnEvery: 800, maxActive: 4, life: 1_700, radius: 54, swarmSize: 5, mix: { swarm: 0.4, gold: 0.1 } }),
      wave({ until: 45_000, spawnEvery: 650, maxActive: 5, life: 1_500, radius: 50, drift: 30, swarmSize: 7, mix: { swarm: 0.45, gold: 0.12, storm: 0.12, power: 0.05 } }),
    ],
  }),
  Object.freeze({
    id: "tempest", num: 7, name: "Eye of the Tempest", sky: "tempest", music: "boss",
    tagline: "Boss storm: tap its glowing cores, dodge the lightning.",
    mechanic: "boss", durationMs: 75_000, stars: [0, 45_000, 60_000], needsBoss: true,
    boss: Object.freeze({ hp: 48, cores: 2, speed: 90, boltEvery: 1_500, coreCooldown: 650 }),
    waves: [
      wave({ until: 75_000, spawnEvery: 900, maxActive: 3, life: 1_600, radius: 50, drift: 30, mix: { gold: 0.15, power: 0.08 } }),
    ],
  }),
]);

/** The booth run: 75 s, every mechanic in four short phases. */
export const CHALLENGE = Object.freeze({
  id: "challenge", num: 0, name: "Challenge", sky: "day", music: "challenge",
  tagline: "75 seconds. Every trick in the sky.", mechanic: "mixed", durationMs: 75_000, stars: [0, 0, 0],
  waves: [
    wave({ id: "liftoff", name: "Lift-off", sky: "dawn", until: 15_000, spawnEvery: 640, maxActive: 4, life: 1_700, radius: 62, mix: { gold: 0.08 } }),
    wave({ id: "crosswind", name: "Crosswind", sky: "day", until: 32_000, spawnEvery: 540, maxActive: 5, life: 1_500, radius: 54, drift: 25, wind: 220, gustEvery: 4_500, mix: { gold: 0.1, storm: 0.1 } }),
    wave({ id: "surge", name: "Power Surge", sky: "sunset", until: 52_000, spawnEvery: 560, maxActive: 6, life: 1_900, radius: 50, drift: 35, chainLen: 3, mix: { gold: 0.1, storm: 0.16, chain: 0.18, power: 0.07 } }),
    wave({ id: "storm", name: "Storm Front", sky: "tempest", until: 75_000, spawnEvery: 450, maxActive: 7, life: 1_400, radius: 46, drift: 60, armorHp: 2, swarmSize: 6, mix: { gold: 0.12, storm: 0.24, armored: 0.12, swarm: 0.12, power: 0.05 } }),
  ],
});

export function levelById(id) {
  if (id === CHALLENGE.id) return CHALLENGE;
  return LEVELS.find(l => l.id === id) || null;
}

/** The wave active at an elapsed time (the last wave holds until the end). */
export function waveAt(level, elapsedMs) {
  for (const w of level.waves) if (elapsedMs < w.until) return w;
  return level.waves[level.waves.length - 1];
}

/**
 * Stars (0-3) for a finished level. The boss level gives no stars unless
 * the boss went down.
 * @param {{stars:number[], needsBoss?:boolean}} level
 * @param {{score:number, bossDefeated?:boolean}} result
 */
export function starsFor(level, result) {
  if (level.needsBoss && !result.bossDefeated) return 0;
  let n = 0;
  for (const goal of level.stars) if (result.score >= goal) n++;
  return n;
}

/** Letter grade shown next to the stars. */
export function gradeFor(stars, score, level) {
  if (stars >= 3) return score >= level.stars[2] * 1.25 ? "S" : "A";
  return ["D", "C", "B"][stars];
}
