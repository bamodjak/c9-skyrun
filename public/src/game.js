// SkyRun page controller: wires the pure core (run, session, leaderboard)
// to the canvas, the DOM screens, sound, and the booth device.

import { ROUND_MS, COUNTDOWN_MS, KIOSK, rankFor } from "./core/config.js";
import { createRun, step, tap, resizeRun, remainingMs } from "./core/run.js";
import { comboMultiplier, summarize } from "./core/scoring.js";
import { S, initialSession, reduce } from "./core/session.js";
import { createRng, randomSeed } from "./core/rng.js";
import { INITIAL_CHARS, DEFAULT_INITIALS, dayKey, qualifies, topScores, insertScore, rankOf, toCSV } from "./core/leaderboard.js";
import { createScenery, setSky, drawSky, drawTarget, createParticles, burst, floatText, drawParticles, clearParticles } from "./art.js";
import { sfx, unlockAudio, setSoundEnabled } from "./audio.js";
import * as store from "./store.js";

/** @param {string} id @returns {HTMLElement} */
const byId = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SOAK = params.has("soak");
const SPEED = SOAK ? Math.max(1, Math.min(8, Number(params.get("speed")) || 1)) : 1;

// ---------------------------------------------------------------- canvas
const canvas = byId("sky");
const g = canvas.getContext("2d", { alpha: false });
let W = 0, H = 0, DPR = 1;

function resize() {
  DPR = Math.min(2, window.devicePixelRatio || 1);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  const b = bounds();
  if (run) resizeRun(run, b);
  if (demo) resizeRun(demo.run, b);
}

const bounds = () => ({ w: W, h: H, top: Math.max(84, H * 0.11) });

// ---------------------------------------------------------------- state
let session = initialSession(performance.now());
let run = null;
let demo = null;
let settings = store.loadSettings();
let scores = SOAK ? [] : store.loadScores();
let lastSummary = null;
let highlightId = null;
let panelIndex = 0, panelSince = 0;
let initials = [];
const scenery = createScenery(createRng(9));
const particles = createParticles();
const soakStats = { runs: 0, frames: 0, fpsMin: Infinity, fpsSum: 0, fpsN: 0, errors: 0, started: performance.now() };

setSoundEnabled(settings.sound && !SOAK);
resize();
addEventListener("resize", resize);

// ---------------------------------------------------------------- helpers
const today = () => dayKey(Date.now());
/** @param {number} n */
const fmt = n => Number(n).toLocaleString("en-US");

function show(id) {
  for (const s of ["attract", "countdown", "results", "initials"]) byId(s).classList.toggle("hide", s !== id);
  byId("hud").classList.toggle("hide", id !== "playing");
}

let bannerTimer = 0;

function banner(text, ms = 1100) {
  const el = byId("banner");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.remove("on"), ms);
}

function dispatch(ev) {
  const prev = session.state;
  session = reduce(session, ev);
  if (session.state !== prev) enter(session.state, prev);
}

// ---------------------------------------------------------------- screens
function enter(state, prev) {
  if (state === S.ATTRACT) {
    run = null;
    demo = null;
    clearParticles(particles);
    setSky(scenery, "attract");
    panelSince = performance.now();
    if (prev !== S.INITIALS) highlightId = null;
    panelIndex = highlightId ? 1 : 0;
    renderPanel();
    show("attract");
    releaseWakeLock();
  } else if (state === S.COUNTDOWN) {
    demo = null;
    clearParticles(particles);
    run = createRun({ seed: randomSeed(), bounds: bounds() }); // fresh object for every player
    lastSummary = null;
    setSky(scenery, "liftoff");
    show("countdown");
    lastCount = 0;
    void requestWakeLock();
  } else if (state === S.PLAYING) {
    show("playing");
    sfx.go();
    banner("GO!", 700);
  } else if (state === S.RESULTS) {
    sfx.end();
    renderResults();
    show("results");
  } else if (state === S.INITIALS) {
    initials = [];
    renderInitials();
    show("initials");
  }
}

function renderPanel() {
  const p = byId("attractPanel");
  const mode = panelIndex % 3;
  if (mode === 0) {
    p.innerHTML = `<h3>How to play</h3><div class="how">
      <div>${icon("#ffffff")}Tap clouds<small>faster = more points</small></div>
      <div>${icon("#ffd75e")}Gold clouds<small>triple points</small></div>
      <div>${icon("#3a3f63", true)}Skip storms<small>they cost you</small></div></div>`;
  } else {
    const day = mode === 1;
    const list = topScores(scores, KIOSK.leaderboardSize, day ? { day: today() } : {});
    p.innerHTML = `<h3>${day ? "Today's top 10" : "All-time top 10"}</h3>` + (list.length
      ? `<ol class="board">${list.map((e, i) => `<li class="${e.id === highlightId ? "me" : ""}"><span class="r">${i + 1}</span><span class="n">${esc(e.initials)}</span><span class="s">${fmt(e.score)}</span></li>`).join("")}</ol>`
      : `<div class="empty">No scores yet${day ? " today" : ""}. Be the first!</div>`);
  }
  p.style.animation = "none";
  void p.offsetWidth;
  p.style.animation = "";
}

function icon(fill, storm = false) {
  return `<svg viewBox="0 0 72 56" aria-hidden="true"><g fill="${fill}"><circle cx="22" cy="32" r="14"/><circle cx="38" cy="24" r="18"/><circle cx="52" cy="32" r="13"/><rect x="20" y="30" width="34" height="16" rx="8"/></g>${storm ? "<path d=\"M40 18 L30 34 H37 L33 48 L46 29 H39 Z\" fill=\"#ffe066\"/>" : ""}</svg>`;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
}

function renderResults() {
  const s = lastSummary;
  byId("resScore").textContent = fmt(s.score);
  byId("resRank").textContent = rankFor(s.score).title;
  const cells = [
    [s.avgReactionMs ? `${s.avgReactionMs} ms` : "–", "Avg reaction"],
    [s.fastestMs ? `${s.fastestMs} ms` : "–", "Fastest tap"],
    [`${s.accuracy}%`, "Accuracy"],
    [s.bestStreak, "Best streak"],
    [s.golds, "Gold clouds"],
    [s.stormHits, "Storms hit"],
  ];
  byId("resStats").innerHTML = cells.map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
  const todayList = topScores(scores, KIOSK.leaderboardSize, { day: today() });
  if (session.qualifies) {
    const preview = insertScore(scores, { id: "_me", initials: "ME", score: s.score, ts: Date.now() });
    const r = rankOf(topScores(preview, KIOSK.leaderboardSize, { day: today() }), "_me");
    byId("resBoard").textContent = `That's #${r} today. Add your initials!`;
    byId("resNext").textContent = "Save my initials";
    byId("resNext").classList.add("gold");
  } else {
    const need = todayList.length ? todayList[todayList.length - 1].score - s.score + 1 : 1;
    byId("resBoard").textContent = s.score > 0 ? `${fmt(need)} more points to reach today's top 10` : "Tap the clouds to score. Give it another go!";
    byId("resNext").textContent = "Next player";
    byId("resNext").classList.remove("gold");
  }
}

function renderInitials() {
  for (let i = 0; i < 3; i++) {
    const el = byId("slot" + i);
    el.textContent = initials[i] || "_";
    el.classList.toggle("on", i === Math.min(initials.length, 2));
  }
}

function buildKeys() {
  const k = byId("keys");
  const chars = [...INITIAL_CHARS];
  k.innerHTML = chars.map(c => `<button data-k="${c}">${c}</button>`).join("")
    + `<button data-k="DEL" class="wide">DEL</button><button data-k="OK" class="wide ok">OK</button>`;
  k.addEventListener("pointerdown", e => {
    const b = e.target.closest("button");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    dispatch({ type: "tap", now: performance.now() });
    const key = b.dataset.k;
    sfx.key();
    if (key === "DEL") initials.pop();
    else if (key === "OK") return saveInitials();
    else if (initials.length < 3) initials.push(key);
    renderInitials();
    if (initials.length === 3) byId("initFoot").textContent = "Tap OK to save";
  });
}

function saveInitials(auto = false) {
  if (!lastSummary || session.state !== S.INITIALS) return;
  const s = lastSummary;
  const entry = {
    id: `${Date.now().toString(36)}-${session.runNo}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    initials: initials.length ? initials.join("") : DEFAULT_INITIALS,
    score: s.score, ts: Date.now(), accuracy: s.accuracy, avgReactionMs: s.avgReactionMs,
  };
  if (SOAK) scores = insertScore(scores, entry);
  else scores = store.saveScore(entry);
  highlightId = entry.id;
  byId("initFoot").textContent = auto ? "Saved" : "Enter your initials · saves automatically";
  dispatch({ type: "initialsDone", now: performance.now() });
}

// ---------------------------------------------------------------- input
function onPlayfieldPointer(e) {
  if (opOpen) return;
  if (e.target.closest("button, input")) return;
  const now = performance.now();
  unlockAudio();
  if (session.state === S.PLAYING && run) {
    e.preventDefault();
    handleTap(run, e.clientX, e.clientY, true);
    return;
  }
  if (session.state === S.ATTRACT) goFullscreenIfKiosk();
  dispatch({ type: "tap", now });
}

function handleTap(r, x, y, real) {
  const res = tap(r, x, y);
  if (!res) return;
  const sc = r.bounds.scale;
  if (res.type === "hit") {
    const gold = res.target.kind === "gold";
    burst(particles, res.x, res.y, gold ? "#ffd75e" : "#ffffff", gold ? 30 : 16, sc);
    floatText(particles, res.x, res.y - res.target.r, `+${res.points}`, gold ? "#ffd75e" : "#ffffff");
    if (real) gold ? sfx.gold() : sfx.pop(r.stats.streak);
    if (real && r.stats.streak > 0 && r.stats.streak % 5 === 0 && comboMultiplier(r.stats.streak) > comboMultiplier(r.stats.streak - 1)) {
      banner(`Combo x${comboMultiplier(r.stats.streak)}`, 700);
    }
  } else if (res.type === "storm") {
    burst(particles, res.x, res.y, "#ff5a78", 22, sc);
    floatText(particles, res.x, res.y - res.target.r, `${res.points}`, "#ff5a78");
    scenery.flash = 0.35;
    if (real) {
      sfx.storm();
      navigator.vibrate?.(60);
    }
  } else if (real) {
    sfx.miss();
    burst(particles, x, y, "rgba(255,255,255,0.6)", 5, sc);
  }
}

window.addEventListener("pointerdown", onPlayfieldPointer, { passive: false });
byId("resNext").addEventListener("click", e => {
  e.stopPropagation();
  session = { ...session, since: Math.min(session.since, performance.now() - 2000) }; // button always works
  dispatch({ type: "tap", now: performance.now() });
});
document.addEventListener("contextmenu", e => e.preventDefault());
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("dblclick", e => e.preventDefault());
addEventListener("keydown", e => {
  if (e.key === "O" && e.shiftKey) return toggleOperator(true);
  if (e.key === "Escape" && opOpen) return toggleOperator(false);
  if (opOpen) return;
  if (session.state === S.INITIALS) {
    const k = e.key.toUpperCase();
    if (e.key === "Backspace") initials.pop();
    else if (e.key === "Enter") return saveInitials();
    else if (k.length === 1 && INITIAL_CHARS.includes(k) && initials.length < 3) initials.push(k);
    renderInitials();
    dispatch({ type: "tap", now: performance.now() });
    return;
  }
  if (e.key === " " || e.key === "Enter") {
    unlockAudio();
    dispatch({ type: "tap", now: performance.now() });
  }
});

// leave the game cleanly if the tablet is locked / app switched mid-run
document.addEventListener("visibilitychange", () => {
  if (document.hidden && (session.state === S.PLAYING || session.state === S.COUNTDOWN)) {
    dispatch({ type: "abort", now: performance.now() });
  }
});

// ---------------------------------------------------------------- operator menu
let opOpen = false;
let pressTimer = 0;
byId("hotspot").addEventListener("pointerdown", e => {
  e.stopPropagation();
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => toggleOperator(true), 3000);
});
for (const ev of ["pointerup", "pointerleave", "pointercancel"]) byId("hotspot").addEventListener(ev, () => clearTimeout(pressTimer));

function toggleOperator(on) {
  opOpen = on;
  if (on && (session.state === S.PLAYING || session.state === S.COUNTDOWN)) dispatch({ type: "abort", now: performance.now() });
  byId("operator").classList.toggle("hide", !on);
  if (on) refreshOperator();
}

function refreshOperator() {
  document.querySelector("[data-op=\"sound\"]").textContent = `Sound: ${settings.sound ? "on" : "off"}`;
  byId("opEvent").value = settings.eventName || "";
  const t = topScores(scores, 1);
  byId("opInfo").textContent = `${scores.length} scores stored on this device · ${topScores(scores, 999, { day: today() }).length} today`
    + (t[0] ? ` · best ever ${t[0].initials} ${fmt(t[0].score)}` : "") + " · works offline once loaded";
  document.querySelectorAll(".opbtn.armed").forEach(b => b.classList.remove("armed"));
}

byId("operator").addEventListener("click", e => {
  const b = e.target.closest("[data-op]");
  if (!b) return;
  const op = b.dataset.op;
  if (op === "close") return toggleOperator(false);
  if (op === "sound") {
    settings.sound = !settings.sound;
    setSoundEnabled(settings.sound);
    store.saveSettings(settings);
  } else if (op === "full") {
    toggleFullscreen();
  } else if (op === "board") {
    window.open("board", "skyrun-board", "popup");
  } else if (op === "csv") {
    const blob = new Blob([toCSV(scores)], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `skyrun-scores-${today()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  } else if (op === "clearday" || op === "clearall") {
    if (!b.classList.contains("armed")) { // two taps to confirm
      b.classList.add("armed");
      b.textContent = "Tap again to confirm";
      return;
    }
    scores = SOAK ? [] : store.clearScores(op === "clearday" ? today() : null);
    b.textContent = op === "clearday" ? "Clear today's scores" : "Clear ALL scores";
    renderPanel();
  }
  refreshOperator();
});
byId("opEvent").addEventListener("input", e => {
  settings.eventName = e.target.value.slice(0, 48);
  store.saveSettings(settings);
  applyEventName();
});

function applyEventName() {
  byId("eventName").textContent = settings.eventName || "Cloud9 booth · fan challenge";
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

function goFullscreenIfKiosk() {
  if (params.has("kiosk") && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {});
}

// keep the tablet screen awake during a run
let wakeLock = null;

async function requestWakeLock() {
  try { wakeLock = await navigator.wakeLock?.request("screen"); } catch { wakeLock = null; }
}

function releaseWakeLock() {
  try { wakeLock?.release(); } catch { /* ignore */ }
  wakeLock = null;
}

// live leaderboard changes from another tab (e.g. operator cleared board)
store.onScoresChanged(() => {
  if (SOAK) return;
  scores = store.loadScores();
  if (session.state === S.ATTRACT) renderPanel();
});

// ---------------------------------------------------------------- bot (attract demo + soak test)
function createBot(seed) {
  const rng = createRng(seed);
  const plan = new Map();
  return {
    play(r) {
      for (const t of r.targets) {
        if (plan.has(t.id)) continue;
        const willTap = t.kind === "storm" ? rng.chance(0.04) : rng.chance(0.9);
        plan.set(t.id, willTap ? t.born + rng.range(230, Math.min(650, t.life * 0.8)) : Infinity);
      }
      for (const t of [...r.targets]) {
        if (r.elapsed >= plan.get(t.id)) {
          plan.delete(t.id);
          handleTap(r, t.x + rng.range(-8, 8), t.y + rng.range(-8, 8), false);
        }
      }
      if (plan.size > 64) for (const id of plan.keys()) if (!r.targets.some(t => t.id === id)) plan.delete(id);
      if (rng.chance(0.004)) handleTap(r, rng.range(0, r.bounds.w), rng.range(r.bounds.top, r.bounds.h), false);
    },
  };
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
let lastCount = 0;
let lastHud = "";

function frame(now) {
  const rawDt = Math.min(100, now - last);
  last = now;
  try {
    tick(now, rawDt);
  } catch (err) {
    recover(err);
  }
  requestAnimationFrame(frame);
}

function tick(now, rawDt) {
  const dt = rawDt * SPEED;
  dispatch({ type: "tick", now });

  if (session.state === S.INITIALS && session.timedOut) saveInitials(true);

  if (session.state === S.ATTRACT) {
    if (now - panelSince > 6500) {
      panelIndex++;
      panelSince = now;
      renderPanel();
    }
    if (!demo && now - session.lastInput > KIOSK.attractDemoAfterMs) {
      demo = { run: createRun({ seed: randomSeed(), bounds: bounds() }), bot: createBot(randomSeed()) };
    }
    if (demo) {
      step(demo.run, dt);
      demo.bot.play(demo.run);
      if (demo.run.over) demo = null;
    }
    if (SOAK && now - session.since > 1500 / SPEED) dispatch({ type: "tap", now });
  }

  if (session.state === S.COUNTDOWN) {
    const left = Math.ceil((COUNTDOWN_MS - (now - session.since)) / 1000);
    if (left !== lastCount && left > 0) {
      lastCount = left;
      byId("countNum").textContent = `${left}`;
      sfx.tick();
    }
  }

  if (session.state === S.PLAYING && run) {
    if (SOAK) {
      run.bot ??= createBot(randomSeed());
      run.bot.play(run);
    }
    const evs = step(run, dt);
    for (const ev of evs) {
      if (ev.type === "phase") {
        setSky(scenery, ev.phase.id);
        banner(ev.phase.name);
        sfx.phase();
      } else if (ev.type === "end") {
        lastSummary = ev.summary;
        const q = qualifies(scores, ev.summary.score, { day: today() });
        soakStats.runs++;
        dispatch({ type: "runEnded", now, qualifies: q });
      }
    }
    if (run) updateHud(run);
  }

  if (SOAK && session.state === S.RESULTS && now - session.since > 2500 / SPEED) dispatch({ type: "tap", now });
  if (SOAK && session.state === S.INITIALS && now - session.since > 800 / SPEED) {
    initials = ["B", "O", "T"];
    saveInitials();
  }

  draw(now, rawDt);
  if (SOAK) soakReport(rawDt);
}

function updateHud(r) {
  const left = remainingMs(r);
  const s = `${r.stats.score}|${r.stats.streak}|${Math.ceil(left / 1000)}|${r.phaseId}`;
  byId("hudTime").style.transform = `scaleX(${left / ROUND_MS})`;
  if (s === lastHud) return;
  lastHud = s;
  byId("hudScore").textContent = fmt(r.stats.score);
  byId("hudCombo").textContent = `x${comboMultiplier(r.stats.streak)}`;
  byId("hudPhase").textContent = `${phaseName(r.phaseId)} · ${Math.ceil(left / 1000)}s`;
  byId("hudTime").parentElement.classList.toggle("low", left < 10_000);
}

const phaseName = id => ({ liftoff: "Lift-off", jetstream: "Jet Stream", storm: "Storm Front" }[id] || "");

function draw(now, dt) {
  drawSky(g, W, H, scenery, dt);
  const r = session.state === S.PLAYING ? run : session.state === S.ATTRACT && demo ? demo.run : null;
  if (r) {
    if (session.state === S.ATTRACT) g.globalAlpha = 0.55;
    for (const t of r.targets) drawTarget(g, t, r.elapsed, r.bounds.scale);
    g.globalAlpha = 1;
  }
  drawParticles(g, particles, dt, Math.max(0.6, Math.min(W, H) / 820));
}

let errorTimes = [];

function recover(err) {
  console.error("SkyRun recovered from an error:", err);
  soakStats.errors++;
  const now = performance.now();
  errorTimes = errorTimes.filter(t => now - t < 60_000).concat(now);
  if (errorTimes.length > 3) location.reload(); // scores survive in localStorage
  run = null;
  demo = null;
  session = initialSession(now);
  enter(S.ATTRACT, null);
}

/** Chrome-only heap size, for the soak overlay. */
function heapBytes() {
  const perf = /** @type {any} */ (performance);
  return perf.memory ? perf.memory.usedJSHeapSize : null;
}

function soakReport(dt) {
  soakStats.frames++;
  const fps = 1000 / Math.max(1, dt);
  soakStats.fpsSum += fps;
  soakStats.fpsN++;
  if (soakStats.frames > 120) soakStats.fpsMin = Math.min(soakStats.fpsMin, fps);
  if (soakStats.frames % 30) return;
  const live = particles.items.filter(p => p.live).length;
  const heap = heapBytes();
  const mem = heap == null ? "n/a" : `${(heap / 1048576).toFixed(1)} MB`;
  const mins = ((performance.now() - soakStats.started) / 60000).toFixed(1);
  const el = byId("soak");
  el.classList.remove("hide");
  el.textContent = `SOAK x${SPEED} · ${mins} min\nruns ${soakStats.runs} · state ${session.state}\nfps avg ${(soakStats.fpsSum / soakStats.fpsN).toFixed(0)} min ${soakStats.fpsMin === Infinity ? "-" : soakStats.fpsMin.toFixed(0)}\nparticles ${live} · targets ${run ? run.targets.length : 0}\nheap ${mem} · errors ${soakStats.errors}`;
  window.__skyrunSoak = { ...soakStats, state: session.state, live, heap };
}

// ---------------------------------------------------------------- boot
buildKeys();
applyEventName();
enter(S.ATTRACT, null);
requestAnimationFrame(frame);
// Debug/test hook used by the browser smoke tests (tools/smoke.mjs).
// noinspection JSUnusedGlobalSymbols
window.__skyrun = { get session() { return session; }, get run() { return run; }, summarize: () => run && summarize(run.stats) };

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
