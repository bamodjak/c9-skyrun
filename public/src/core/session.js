// Booth session flow as a pure reducer.
//
//   attract --tap--------------------------> countdown (Challenge)
//   attract --openLevels--> levels --startLevel--> countdown (that level)
//   countdown --2.4 s--> playing --runEnded--> results
//   playing/countdown --pause--> paused --resume--> playing / countdown
//   results --tap--> name (Challenge score made today's board)
//                --> attract (Challenge, no board)   --> levels (a level)
//   results --retry/next--> countdown (levels only)
//   name --nameDone--> attract
//
// Every idle screen has a timeout that leads back toward attract, so a
// player who walks away never blocks the next person in line.

import { COUNTDOWN_MS, KIOSK } from "./config.js";

export const S = Object.freeze({
  ATTRACT: "attract",
  LEVELS: "levels",
  COUNTDOWN: "countdown",
  PLAYING: "playing",
  PAUSED: "paused",
  RESULTS: "results",
  NAME: "name",
});

export const MODE = Object.freeze({ CHALLENGE: "challenge", LEVEL: "level" });

export function initialSession(now = 0) {
  return {
    state: S.ATTRACT, since: now, lastInput: now, runNo: 0,
    mode: MODE.CHALLENGE, levelId: "challenge", qualifies: false,
    pausedFrom: null, pausedLeft: 0, autoSave: false, timedOut: false,
  };
}

const RESULTS_MIN_MS = 1_200; // ignore taps that were meant for the last cloud

/**
 * @param {object} s current session
 * @param {{type:string, now:number, qualifies?:boolean, levelId?:string}} ev
 *   types: tap, tick, openLevels, back, startLevel, retry, next, pause,
 *   resume, quit, runEnded, nameDone, abort
 * @returns new session object (never mutates)
 */
export function reduce(s, ev) {
  const now = ev.now;
  const to = (state, extra = {}) => ({ ...s, ...extra, state, since: now, lastInput: now });
  const touched = ev.type === "tap" ? { ...s, lastInput: now } : s;
  const home = () => to(S.ATTRACT, { qualifies: false, autoSave: false, timedOut: false, pausedFrom: null, mode: MODE.CHALLENGE, levelId: "challenge" });
  const startRun = (mode, levelId) => to(S.COUNTDOWN, { mode, levelId, runNo: s.runNo + 1, qualifies: false, pausedFrom: null });

  if (ev.type === "abort") return home();

  switch (s.state) {
    case S.ATTRACT:
      if (ev.type === "tap") return startRun(MODE.CHALLENGE, "challenge");
      if (ev.type === "openLevels") return to(S.LEVELS);
      return s;

    case S.LEVELS:
      if (ev.type === "startLevel" && ev.levelId) return startRun(MODE.LEVEL, ev.levelId);
      if (ev.type === "back") return home();
      if (ev.type === "tick" && now - s.lastInput >= KIOSK.levelsIdleMs) return home();
      return touched;

    case S.COUNTDOWN:
      if (ev.type === "pause") return to(S.PAUSED, { pausedFrom: S.COUNTDOWN, pausedLeft: Math.max(0, COUNTDOWN_MS - (now - s.since)) });
      if (ev.type === "tick" && now - s.since >= COUNTDOWN_MS) return to(S.PLAYING);
      return touched;

    case S.PLAYING:
      if (ev.type === "pause") return to(S.PAUSED, { pausedFrom: S.PLAYING });
      if (ev.type === "runEnded") return to(S.RESULTS, { qualifies: s.mode === MODE.CHALLENGE && !!ev.qualifies });
      return touched;

    case S.PAUSED:
      if (ev.type === "resume") {
        // a paused countdown restarts the beats it had left
        if (s.pausedFrom === S.COUNTDOWN) return { ...to(S.COUNTDOWN), since: now - (COUNTDOWN_MS - s.pausedLeft), pausedFrom: null };
        return to(S.PLAYING, { pausedFrom: null });
      }
      if (ev.type === "quit") return s.mode === MODE.LEVEL ? to(S.LEVELS, { pausedFrom: null }) : home();
      if (ev.type === "tick" && now - s.lastInput >= KIOSK.pausedIdleMs) return home();
      return touched;

    case S.RESULTS: {
      const ready = now - s.since >= RESULTS_MIN_MS;
      if (s.mode === MODE.LEVEL) {
        if (ready && (ev.type === "retry" || ev.type === "next") && ev.levelId) return startRun(MODE.LEVEL, ev.levelId);
        if ((ready && (ev.type === "tap" || ev.type === "back")) || (ev.type === "tick" && now - s.lastInput >= KIOSK.resultsIdleMs)) {
          return to(S.LEVELS);
        }
        return touched;
      }
      if (ready && ev.type === "tap") return s.qualifies ? to(S.NAME, { autoSave: false, timedOut: false }) : home();
      if (ev.type === "tick" && now - s.lastInput >= KIOSK.resultsIdleMs) {
        // walked away: still keep a qualifying score, under the default name
        return s.qualifies ? to(S.NAME, { autoSave: true, timedOut: false }) : home();
      }
      return touched;
    }

    case S.NAME:
      if (ev.type === "nameDone") return home();
      if (ev.type === "tick" && (s.autoSave || now - s.lastInput >= KIOSK.nameIdleMs)) return { ...s, timedOut: true };
      return touched;

    default:
      return initialSession(now);
  }
}
