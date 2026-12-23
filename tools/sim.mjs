// Calibrate star goals: plays every level with bots of three skill levels
// over many seeds and prints score percentiles.
//   node tools/sim.mjs [runsPerSkill]
import process from "node:process";
import { LEVELS, CHALLENGE, starsFor } from "../public/src/core/levels.js";
import { createRun, step, tap } from "../public/src/core/run.js";
import { createBot, SKILLS } from "../public/src/core/bot.js";

const N = Number(process.argv[2]) || 40;
const VIEWS = [{ w: 412, h: 915 }, { w: 915, h: 412 }, { w: 1280, h: 800 }];

export function playOnce(level, skill, seed, view) {
  const run = createRun({ seed, level, bounds: { ...view, top: Math.max(84, view.h * 0.11) } });
  const bot = createBot(seed ^ 0x5bd1e995, skill);
  let ev;
  for (let i = 0; i < 20_000 && !run.over; i++) {
    ev = step(run, 1000 / 60);
    for (const [x, y] of bot.decide(run)) tap(run, x, y);
  }
  return { ...ev.find(e => e.type === "end").summary, timeMs: run.elapsed };
}

const pct = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
for (const level of [...LEVELS, CHALLENGE]) {
  const row = [];
  for (const [name, skill] of Object.entries(SKILLS)) {
    const scores = [], stars = [], boss = [], bossT = [];
    for (let i = 0; i < N; i++) {
      const s = playOnce(level, skill, 1000 + i * 7919, VIEWS[i % 3]);
      scores.push(s.score);
      stars.push(starsFor(level, s));
      if (level.boss) { boss.push(s.bossDefeated ? 1 : 0); if (s.bossDefeated) bossT.push(s.timeMs); }
    }
    scores.sort((a, b) => a - b);
    const avgStars = (stars.reduce((a, b) => a + b, 0) / N).toFixed(1);
    row.push(`${name}: p25 ${pct(scores, 0.25)} med ${pct(scores, 0.5)} p75 ${pct(scores, 0.75)} stars ${avgStars}` + (boss.length ? ` boss ${Math.round(100 * boss.reduce((a, b) => a + b, 0) / N)}% in ~${Math.round(bossT.reduce((a, b) => a + b, 0) / Math.max(1, bossT.length) / 1000)}s` : ""));
  }
  console.log(`${level.num} ${level.name} [${level.stars.join("/")}]\n  ` + row.join("\n  "));
}
