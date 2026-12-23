// A simple player model. Drives the attract-screen demo, the soak test, and
// tools/sim.mjs (which calibrates star goals). Pure: it decides taps; the
// caller performs them through its own tap handler.

import { createRng } from "./rng.js";
import { corePos } from "./run.js";

/** Skill presets: reaction window (ms), chance to go for a target, chance to tap a storm by mistake. */
export const SKILLS = Object.freeze({
  casual: Object.freeze({ react: [480, 900], aim: 0.82, stormSlip: 0.1, focus: 2 }),
  good: Object.freeze({ react: [320, 620], aim: 0.92, stormSlip: 0.05, focus: 3 }),
  pro: Object.freeze({ react: [230, 430], aim: 0.97, stormSlip: 0.02, focus: 4 }),
});

/**
 * @param {number} seed
 * @param {{react:number[], aim:number, stormSlip:number, focus:number}} [skill]
 */
export function createBot(seed, skill = SKILLS.good) {
  const rng = createRng(seed);
  const plan = new Map(); // target id -> sky time to tap (Infinity = ignore)
  let nextFree = 0;      // a human can only tap so often
  let coreAt = 0;
  const tapGap = 1000 / (skill.focus * 1.6);
  const out = [];

  return {
    /** Returns the taps to make now as [x, y] pairs (array reused between calls). */
    decide(run) {
      out.length = 0;
      const now = run.sky;
      for (const t of run.targets) {
        if (plan.has(t.id)) continue;
        let go;
        if (t.kind === "storm") go = rng.chance(skill.stormSlip);
        else go = rng.chance(skill.aim);
        const delay = rng.range(skill.react[0], skill.react[1]) + (t.kind === "chain" ? t.order * 160 : 0);
        plan.set(t.id, go ? t.age > 0 ? now + delay - t.age : now + delay : Infinity);
      }
      if (run.elapsed >= nextFree) {
        let best = null;
        for (const t of run.targets) {
          const at = plan.get(t.id);
          if (at === undefined || now < at) continue;
          if (t.kind === "chain") {
            const c = run.chains[t.group];
            if (c && !c.broken && c.next !== t.order) continue;
          }
          if (t.x < 0 || t.x > run.bounds.w) continue;
          if (!best || at < plan.get(best.id)) best = t;
        }
        if (best) {
          if (best.kind !== "armored" || best.hp <= 1) plan.delete(best.id);
          else plan.set(best.id, now + 110);
          out.push([best.x + rng.range(-6, 6), best.y + rng.range(-6, 6)]);
          nextFree = run.elapsed + tapGap * rng.range(0.7, 1.3);
        } else if (run.boss && !run.boss.down && run.elapsed >= coreAt) {
          const i = run.boss.cores.findIndex(c => c.live && run.elapsed >= c.readyAt);
          if (i >= 0) {
            const p = corePos(run.boss, i);
            out.push([p.x + rng.range(-4, 4), p.y + rng.range(-4, 4)]);
            coreAt = run.elapsed + rng.range(skill.react[0], skill.react[1]) * 0.8;
            nextFree = run.elapsed + tapGap;
          }
        }
      }
      if (plan.size > 80) for (const id of plan.keys()) if (!run.targets.some(t => t.id === id)) plan.delete(id);
      return out;
    },
  };
}
