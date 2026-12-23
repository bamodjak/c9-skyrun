import { createRun, step } from "../public/src/core/run.js";

export const FRAME = 1000 / 60;
export const PHONE = { w: 412, h: 915 };
export const PHONE_LAND = { w: 915, h: 412 };
export const TABLET = { w: 1280, h: 800 };

/** Step a run to its end, collecting copies of every event. */
export function playOut(run, onFrame = () => {}) {
  const all = [];
  for (let guard = 0; !run.over && guard < 20_000; guard++) {
    for (const e of step(run, FRAME)) all.push(e);
    onFrame(run);
  }
  return all;
}

export function stepUntil(run, pred, max = 20_000) {
  for (let i = 0; i < max && !run.over; i++) {
    if (pred(run)) return true;
    step(run, FRAME);
  }
  return pred(run);
}

export const newRun = (level, seed = 1, bounds = TABLET) => createRun({ seed, level, bounds });
