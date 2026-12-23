// Booth session flow as a pure reducer:
//
//   1. attract: title + demo; a tap starts the countdown
//   2. countdown: three seconds, then the run starts
//   3. playing: 75 seconds; the run ending opens results
//   4. results: a tap or idle timeout leads to initials (score made today's
//      board) or straight back to attract
//   5. initials: done or idle timeout returns to attract
//
// Every path ends back in attract, and every idle screen has a timeout, so a
// player who walks away never blocks the next person in line.

import { COUNTDOWN_MS, KIOSK } from "./config.js";

export const S = Object.freeze({
  ATTRACT: "attract",
  COUNTDOWN: "countdown",
  PLAYING: "playing",
  RESULTS: "results",
  INITIALS: "initials",
});

export function initialSession(now = 0) {
  return { state: S.ATTRACT, since: now, runNo: 0, qualifies: false, lastInput: now };
}

const RESULTS_MIN_MS = 1_200; // ignore taps that were meant for the last cloud

/**
 * @param {object} s current session
 * @param {{type:string, now:number, qualifies?:boolean}} ev
 *   types: "tap", "tick", "runEnded", "initialsDone", "abort"
 * @returns new session object (never mutates)
 */
export function reduce(s, ev) {
  const now = ev.now;
  const to = (state, extra = {}) => ({ ...s, ...extra, state, since: now, lastInput: now });
  const touched = ev.type === "tap" ? { ...s, lastInput: now } : s;

  if (ev.type === "abort") return to(S.ATTRACT, { qualifies: false, autoSave: false, timedOut: false });

  switch (s.state) {
    case S.ATTRACT:
      if (ev.type === "tap") return to(S.COUNTDOWN, { runNo: s.runNo + 1, qualifies: false });
      return s;

    case S.COUNTDOWN:
      if (ev.type === "tick" && now - s.since >= COUNTDOWN_MS) return to(S.PLAYING);
      return touched;

    case S.PLAYING:
      if (ev.type === "runEnded") return to(S.RESULTS, { qualifies: !!ev.qualifies });
      return touched;

    case S.RESULTS:
      if (ev.type === "tap" && now - s.since >= RESULTS_MIN_MS) {
        return s.qualifies ? to(S.INITIALS, { autoSave: false, timedOut: false }) : to(S.ATTRACT);
      }
      if (ev.type === "tick" && now - s.lastInput >= KIOSK.resultsIdleMs) {
        // walked away: still keep a qualifying score, under the default initials
        return s.qualifies ? to(S.INITIALS, { autoSave: true, timedOut: false }) : to(S.ATTRACT);
      }
      return touched;

    case S.INITIALS:
      if (ev.type === "initialsDone") return to(S.ATTRACT, { qualifies: false, autoSave: false, timedOut: false });
      if (ev.type === "tick" && (s.autoSave || now - s.lastInput >= KIOSK.initialsIdleMs)) {
        return { ...s, timedOut: true };
      }
      return touched;

    default:
      return initialSession(now);
  }
}
