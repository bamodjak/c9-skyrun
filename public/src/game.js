// SkyRun page controller: wires the pure core (run, session, levels,
// leaderboard, progress) to the canvas, the DOM screens, sound, haptics and
// the booth device.

import { COUNTDOWN_MS, KIOSK, POWERS, rankFor } from "./core/config.js";
import { CHALLENGE, LEVELS, levelById, starsFor, gradeFor } from "./core/levels.js";
import { createRun, step, tap, resizeRun, remainingMs, isShielded } from "./core/run.js";
import { comboCall, comboMultiplier } from "./core/scoring.js";
import { S, MODE, initialSession, reduce } from "./core/session.js";
import { createRng, randomSeed } from "./core/rng.js";
import { createBot, SKILLS } from "./core/bot.js";
import { dayKey, qualifies, topScores, insertScore, rankForScore, toCSV } from "./core/leaderboard.js";
import { NAME_MAX, DEFAULT_NAME, typeKey, validateName } from "./core/names.js";
import { isUnlocked, recordLevel, totalStars, maxStars } from "./core/progress.js";
import { createScenery, setSky, drawSky, drawFlash, drawRun, drawGustArrow, flash, clearSprites, prewarm } from "./art.js";
import { createFx, burst, ring, confetti, floatText, shake, updateShake, drawFx, clearFx, liveCount } from "./fx.js";
import {
  sfx, unlockAudio, setSoundEnabled, setMusicEnabled, playMusic, stopMusic, setMusicIntensity, suspendAudio, resumeAudio,
} from "./audio.js";
import * as store from "./store.js";

/** @param {string} id @returns {HTMLElement} */
const byId = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const SOAK = params.has("soak");
const SOAK_LEVELS = SOAK && params.get("mode") === "levels";
const SPEED = SOAK ? Math.max(1, Math.min(8, Number(params.get("speed")) || 1)) : 1;
const REDUCED = matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------------------------------------------------------------- canvas
const canvas = /** @type {HTMLCanvasElement} */ (byId("sky"));
const g = canvas.getContext("2d", { alpha: false, desynchronized: true });
let W = 0, H = 0, DPR = 1;
let dprCap = Math.min(2, window.devicePixelRatio || 1);

function resize() {
  DPR = Math.max(1, Math.min(dprCap, window.devicePixelRatio || 1));
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = Math.round(W * DPR);
  canvas.height = Math.round(H * DPR);
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  const b = bounds();
  if (run) resizeRun(run, b);
  if (demo) resizeRun(demo.run, b);
}

const hudHeight = () => Math.max(84, Math.min(118, H * 0.11));
const bounds = () => ({ w: W, h: H, top: hudHeight() });
const uiScale = () => Math.max(0.6, Math.min(1.4, Math.min(W, H) / 820));

// ---------------------------------------------------------------- state
let session = initialSession(performance.now());
let run = null;
let demo = null;
let settings = store.loadSettings();
let scores = SOAK ? [] : store.loadScores();
let progress = store.loadProgress();
let lastSummary = null;
let lastLevelResult = null;
let highlightId = null;
let panelIndex = 0, panelSince = 0;
let name = "";
let hitStop = 0;
let gust = { dir: 1, alpha: 0 };
let lastBeat = 0;
const scenery = createScenery(createRng(9));
const fx = createFx();
fx.reduced = REDUCED;
const soakStats = { runs: 0, frames: 0, fpsMin: Infinity, fpsSum: 0, fpsN: 0, errors: 0, started: performance.now() };

setSoundEnabled(settings.sound && !SOAK);
setMusicEnabled(settings.music && !SOAK);
resize();
addEventListener("resize", resize);

// ---------------------------------------------------------------- helpers
const today = () => dayKey(Date.now());
/** @param {number} n */
const fmt = n => Number(n).toLocaleString("en-US");
const currentLevel = () => levelById(session.levelId) || CHALLENGE;

/** @param {number|number[]} pattern */
function buzz(pattern) {
  if (!settings.haptics || SOAK) return;
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
}

const SCREENS = ["attract", "levels", "countdown", "paused", "results", "name"];

function show(id) {
  for (const s of SCREENS) byId(s).classList.toggle("hide", s !== id);
  byId("hud").classList.toggle("hide", id !== "playing" && id !== "countdown");
  document.body.dataset.screen = id;
}

let bannerTimer = 0, calloutTimer = 0;

function banner(text, ms = 1100) {
  const el = byId("banner");
  el.textContent = text;
  el.classList.remove("on");
  void el.offsetWidth;
  el.classList.add("on");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => el.classList.remove("on"), ms);
}

function callout(text, tier = 0) {
  const el = byId("callout");
  el.textContent = text;
  el.dataset.tier = String(tier);
  el.classList.remove("on");
  void el.offsetWidth;
  el.classList.add("on");
  clearTimeout(calloutTimer);
  calloutTimer = setTimeout(() => el.classList.remove("on"), 900);
}

function dispatch(ev) {
  const prev = session.state;
  session = reduce(session, ev);
  if (session.state !== prev) enter(session.state, prev);
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

// ---------------------------------------------------------------- screens
function enter(state, prev) {
  if (state !== S.PLAYING) stopMusic();
  if (state === S.ATTRACT) {
    run = null;
    demo = null;
    clearFx(fx);
    setSky(scenery, "attract");
    panelSince = performance.now();
    if (prev !== S.NAME) highlightId = null;
    panelIndex = highlightId ? 1 : 0;
    renderPanel();
    renderStarCount();
    show("attract");
    releaseWakeLock();
  } else if (state === S.LEVELS) {
    run = null;
    demo = null;
    clearFx(fx);
    setSky(scenery, "night");
    renderLevels();
    show("levels");
    releaseWakeLock();
  } else if (state === S.COUNTDOWN) {
    if (prev === S.PAUSED) {
      show("countdown");
      return;
    }
    demo = null;
    clearFx(fx);
    const level = currentLevel();
    run = createRun({ seed: randomSeed(), bounds: bounds(), level }); // fresh object for every player
    lastSummary = null;
    lastLevelResult = null;
    hitStop = 0;
    gust.alpha = 0;
    setSky(scenery, level.waves[0].sky || level.sky);
    prewarm(DPR, run.bounds.scale);
    byId("countLevel").textContent = level === CHALLENGE ? "75-second Challenge" : `Level ${level.num} · ${level.name}`;
    byId("countSub").textContent = level.tagline;
    byId("hudBoss").classList.toggle("hide", !level.boss);
    show("countdown");
    lastCount = 0;
    lastHud.score = -1;
    updateHud(run);
    void requestWakeLock();
  } else if (state === S.PLAYING) {
    show("playing");
    const level = currentLevel();
    if (prev !== S.PAUSED) {
      sfx.go();
      banner(level === CHALLENGE ? run.wave.name || "GO!" : "GO!", 800);
    }
    playMusic(level.music, level === CHALLENGE ? level.waves.indexOf(run.wave) : 0);
  } else if (state === S.PAUSED) {
    byId("pausedInfo").textContent = run ? `${currentLevel().name} · ${fmt(run.stats.score)} pts · ${Math.ceil(remainingMs(run) / 1000)} s left` : "";
    show("paused");
  } else if (state === S.RESULTS) {
    sfx.end();
    renderResults();
    show("results");
  } else if (state === S.NAME) {
    name = "";
    renderName();
    byId("nameFoot").textContent = "Up to 12 letters, numbers or spaces · Skip saves as FAN";
    show("name");
  }
}

function renderStarCount() {
  byId("starCount").textContent = `${totalStars(progress)}/${maxStars()}`;
}

const HOW = [
  ["#ffffff", "Tap clouds", "faster = more points"],
  ["#ffd75e", "Gold clouds", "triple points"],
  ["#3a3f63", "Skip storms", "they cost you", true],
];

function renderPanel() {
  const p = byId("attractPanel");
  const mode = panelIndex % 3;
  if (mode === 0) {
    p.innerHTML = `<h3>How to play</h3><div class="how">${HOW.map(([c, t, s, st]) => `<div>${icon(c, st)}${t}<small>${s}</small></div>`).join("")}</div>
      <p class="how-more">Wind, chains, power-ups and armored clouds join as the sky gets wilder.</p>`;
  } else {
    const day = mode === 1;
    const list = topScores(scores, KIOSK.leaderboardSize, day ? { day: today() } : {});
    p.innerHTML = `<h3>${day ? "Today's top 10" : "All-time top 10"}</h3>` + (list.length
      ? `<ol class="board">${list.map((e, i) => `<li class="${e.id === highlightId ? "me" : ""}"><span class="r">${i + 1}</span><span class="n">${esc(e.name)}</span><span class="s">${fmt(e.score)}</span></li>`).join("")}</ol>`
      : `<div class="empty">No scores yet${day ? " today" : ""}. Be the first!</div>`);
  }
  p.style.animation = "none";
  void p.offsetWidth;
  p.style.animation = "";
}

function icon(fill, storm = false) {
  return `<svg viewBox="0 0 72 56" aria-hidden="true"><g fill="${fill}"><circle cx="22" cy="32" r="14"/><circle cx="38" cy="24" r="18"/><circle cx="52" cy="32" r="13"/><rect x="20" y="30" width="34" height="16" rx="8"/></g>${storm ? "<path d=\"M40 18 L30 34 H37 L33 48 L46 29 H39 Z\" fill=\"#ffe066\"/>" : ""}</svg>`;
}

const MECH_ICON = { basics: "☁", wind: "➜", chain: "①", power: "⚡", armor: "⛨", swarm: "✦", boss: "☈" };

function renderLevels() {
  const grid = byId("levelGrid");
  grid.innerHTML = LEVELS.map((l, i) => {
    const open = isUnlocked(progress, i);
    const rec = progress.levels[l.id];
    const stars = rec?.stars ?? 0;
    const starHtml = [0, 1, 2].map(k => `<i class="${k < stars ? "on" : ""}">★</i>`).join("");
    return `<button class="lv-card ${open ? "" : "locked"} sky-${l.sky}" data-level="${l.id}" data-index="${i}">
      <span class="lv-num">${open ? l.num : "🔒"}</span>
      <span class="lv-icon" aria-hidden="true">${MECH_ICON[l.mechanic] || ""}</span>
      <span class="lv-name">${esc(l.name)}</span>
      <span class="lv-tag">${open ? esc(l.tagline) : `Earn 1★ on ${esc(LEVELS[i - 1].name)}`}</span>
      <span class="lv-foot"><span class="lv-starrow">${starHtml}</span><span class="lv-best">${rec ? fmt(rec.best) : open ? "New" : ""}</span></span>
    </button>`;
  }).join("");
  byId("levelsStars").textContent = `★ ${totalStars(progress)}/${maxStars()}`;
}

function renderResults() {
  const s = lastSummary;
  const level = currentLevel();
  const isLevel = session.mode === MODE.LEVEL;
  byId("resScore").textContent = fmt(s.score);
  const cells = [
    [s.avgReactionMs ? `${s.avgReactionMs} ms` : "–", "Avg reaction"],
    [s.fastestMs ? `${s.fastestMs} ms` : "–", "Fastest tap"],
    [`${s.accuracy}%`, "Accuracy"],
    [s.bestStreak, "Best streak"],
  ];
  if (level.mechanic === "boss") cells.push([s.coreHits, "Core hits"], [s.bossDefeated ? "Yes" : "No", "Tempest down"]);
  else if (level.mechanic === "chain") cells.push([s.chains, "Chains"], [s.golds, "Gold clouds"]);
  else cells.push([s.golds, "Gold clouds"], [s.stormHits, "Storms hit"]);
  byId("resStats").innerHTML = cells.map(([v, l]) => `<div class="stat"><b>${v}</b><span>${l}</span></div>`).join("");
  const starsEl = byId("resStars");
  const retry = byId("resRetry"), next = byId("resNext");
  if (isLevel) {
    const r = lastLevelResult;
    byId("resTitle").textContent = `LEVEL ${level.num} · ${level.name.toUpperCase()}`;
    starsEl.classList.remove("hide");
    [...starsEl.children].forEach((el, i) => {
      el.className = "";
      if (i < r.stars) setTimeout(() => {
        el.className = "on";
        sfx.star(i);
        buzz(20);
        const rect = el.getBoundingClientRect();
        burst(fx, rect.left + rect.width / 2, rect.top + rect.height / 2, "#ffd75e", 18, uiScale());
      }, 350 + i * 380);
    });
    byId("resRank").textContent = `Grade ${r.grade}` + (r.newBest ? " · New best!" : ` · Best ${fmt(progress.levels[level.id]?.best ?? s.score)}`);
    const msg = level.needsBoss && !s.bossDefeated ? "Take the Tempest down to earn stars."
      : r.stars < 3 ? `${fmt(level.stars[r.stars] - s.score)} more points for ${r.stars + 1}★`
        : "Perfect sky. Three stars!";
    byId("resBoard").textContent = r.unlocked ? `Unlocked: ${levelById(r.unlocked).name}!` : msg;
    retry.classList.remove("hide");
    const idx = LEVELS.indexOf(level);
    const hasNext = idx + 1 < LEVELS.length && isUnlocked(progress, idx + 1);
    next.textContent = hasNext ? "Next level" : "Levels";
    next.dataset.action = hasNext ? "next" : "back";
    next.classList.toggle("gold", hasNext);
    if (r.stars === 3 || r.newBest) setTimeout(() => confetti(fx, W, 90, uiScale()), 400);
    return;
  }
  byId("resTitle").textContent = "RUN COMPLETE";
  starsEl.classList.add("hide");
  retry.classList.add("hide");
  byId("resRank").textContent = rankFor(s.score).title;
  const todayList = topScores(scores, KIOSK.leaderboardSize, { day: today() });
  next.dataset.action = "tap";
  if (session.qualifies) {
    const r = rankForScore(todayList, s.score);
    byId("resBoard").textContent = `That's #${r} today. Put your name on the board!`;
    next.textContent = "Save my name";
    next.classList.add("gold");
    if (r === 1) setTimeout(() => confetti(fx, W, 110, uiScale()), 300);
  } else {
    const need = todayList.length ? todayList[todayList.length - 1].score - s.score + 1 : 1;
    byId("resBoard").textContent = s.score > 0 ? `${fmt(need)} more points to reach today's top 10` : "Tap the clouds to score. Give it another go!";
    next.textContent = "Next player";
    next.classList.remove("gold");
  }
}

// ---------------------------------------------------------------- name entry
const KEY_ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];

function buildKeyboard() {
  const k = byId("kbd");
  k.innerHTML = KEY_ROWS.map((row, i) => `<div class="kr">${[...row].map(c => `<button data-k="${c}">${c}</button>`).join("")}${i === 3 ? "<button data-k=\"DEL\" class=\"wide del\" aria-label=\"Delete\">⌫</button>" : ""}</div>`).join("")
    + "<div class=\"kr\"><button data-k=\"SKIP\" class=\"wide skip\">Skip</button><button data-k=\" \" class=\"space\">Space</button><button data-k=\"OK\" class=\"wide ok\">Save</button></div>";
  k.addEventListener("pointerdown", e => {
    const b = /** @type {HTMLElement} */ (e.target).closest("button");
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    b.classList.add("down");
    setTimeout(() => b.classList.remove("down"), 120);
    pressKey(b.dataset.k);
  });
}

function pressKey(key) {
  if (session.state !== S.NAME) return;
  dispatch({ type: "tap", now: performance.now() });
  sfx.key();
  buzz(5);
  if (key === "OK") return saveName(false);
  if (key === "SKIP") {
    name = "";
    return saveName(false);
  }
  const before = name;
  name = typeKey(name, key);
  if (name === before && key !== "DEL") {
    byId("nameText").parentElement.classList.remove("nope");
    void byId("nameText").offsetWidth;
    byId("nameText").parentElement.classList.add("nope");
  }
  renderName();
}

function renderName() {
  byId("nameText").textContent = name;
  byId("nameCount").textContent = `${name.length}/${NAME_MAX}`;
  byId("nameText").parentElement.classList.toggle("full", name.length >= NAME_MAX);
}

function saveName(auto) {
  if (!lastSummary || session.state !== S.NAME) return;
  const v = validateName(name);
  if (!auto && name && v.reason === "blocked") {
    byId("nameFoot").textContent = "Let's keep it friendly. Try another name, or Skip.";
    name = "";
    renderName();
    sfx.wrong();
    return;
  }
  const s = lastSummary;
  const entry = {
    id: `${Date.now().toString(36)}-${session.runNo}-${Math.floor(Math.random() * 1e6).toString(36)}`,
    name: v.name, score: s.score, ts: Date.now(), accuracy: s.accuracy, avgReactionMs: s.avgReactionMs, bestStreak: s.bestStreak,
  };
  if (SOAK) scores = insertScore(scores, entry);
  else scores = store.saveScore(entry);
  highlightId = entry.id;
  sfx.gold();
  dispatch({ type: "nameDone", now: performance.now() });
}

// ---------------------------------------------------------------- input
function onPointer(e) {
  if (opOpen) return;
  if (/** @type {HTMLElement} */ (e.target).closest("button, input")) return;
  const now = performance.now();
  unlockAudio();
  if (session.state === S.PLAYING && run) {
    e.preventDefault();
    if (hitStop > 0) hitStop = 0; // never eat a tap: resolve it right away
    handleTap(run, e.clientX, e.clientY, true);
    return;
  }
  if (session.state === S.PAUSED || session.state === S.LEVELS || session.state === S.NAME) return;
  if (session.state === S.ATTRACT) goFullscreenIfKiosk();
  dispatch({ type: "tap", now });
}

const KIND_COLOR = { cloud: "#ffffff", gold: "#ffd75e", chain: "#7ff1ff", armored: "#c9d6ea", swarm: "#ff9fe6" };
const POWER_COLOR = { slow: "#7ee8ff", magnet: "#ff7ad9", shield: "#8cff9e" };

function handleTap(r, x, y, real) {
  const res = tap(r, x, y);
  if (!res) return;
  const sc = r.bounds.scale;
  const sound = real || !SOAK;
  if (!real && session.state === S.ATTRACT) return demoFx(res, sc);
  switch (res.type) {
    case "hit": {
      popFx(res, sc, sound);
      if (res.extra) for (const e of res.extra) popFx(e, sc, false);
      if (res.chainDone) {
        callout(`Chain x${res.chainLen}!`, 1);
        floatText(fx, res.x, res.y - 60 * sc, `+${fmt(res.chainDone)}`, "#7ff1ff", 1.3);
        ring(fx, res.x, res.y, "#7ff1ff", 120, sc, 500);
        if (sound) sfx.chainDone(res.chainLen);
        hitStop = Math.max(hitStop, 70);
        shake(fx, 0.25);
        buzz([12, 30, 12]);
      }
      const call = comboCall(r.stats.streak);
      if (call) {
        const tier = Math.min(4, Math.floor(r.stats.streak / 15));
        callout(call, tier);
        if (sound) sfx.combo(tier);
        ring(fx, res.x, res.y, "#ffffff", 160, sc, 600);
        shake(fx, 0.2);
        hitStop = Math.max(hitStop, 60);
        buzz([15, 25, 15]);
        bumpCombo();
      } else if (r.stats.streak > 0 && r.stats.streak % 5 === 0 && comboMultiplier(r.stats.streak) > comboMultiplier(r.stats.streak - 1)) {
        bumpCombo();
      }
      break;
    }
    case "crack":
      burst(fx, res.x, res.y, "#c9d6ea", 10, sc, 0.7);
      floatText(fx, res.x, res.y - 40 * sc, `+${res.points}`, "#e3ecff", 0.8);
      ring(fx, res.x, res.y, "#e3ecff", 60, sc, 250);
      shake(fx, 0.1);
      if (sound) sfx.crack();
      buzz(10);
      break;
    case "wrong":
      floatText(fx, res.x, res.y - 50 * sc, `Tap ${res.need} first`, "#7ff1ff", 0.8);
      if (sound) sfx.wrong();
      buzz(20);
      break;
    case "power": {
      const p = POWERS[res.power];
      ring(fx, res.x, res.y, POWER_COLOR[res.power], 200, sc, 600);
      burst(fx, res.x, res.y, POWER_COLOR[res.power], 24, sc);
      callout(`${p.name}!`, 2);
      flash(scenery, 0.18, res.power === "slow" ? "120,220,255" : res.power === "magnet" ? "255,120,220" : "140,255,160");
      if (sound) sfx.power(res.power);
      buzz([10, 20, 30]);
      break;
    }
    case "core":
      burst(fx, res.x, res.y, "#ffe26b", 22, sc, 1.2);
      ring(fx, res.x, res.y, "#ffe26b", 90, sc, 350);
      floatText(fx, res.x, res.y - 40 * sc, `+${res.points - (res.bossDown || 0)}`, "#ffe26b", 1.1);
      shake(fx, 0.22);
      hitStop = Math.max(hitStop, 45);
      if (sound) sfx.core();
      buzz(25);
      if (res.bossDown) bossDownFx(r, res.bossDown, sound);
      break;
    case "bossBody":
      if (sound) sfx.miss();
      ring(fx, x, y, "rgba(255,255,255,0.5)", 40, sc, 250);
      break;
    case "storm":
      burst(fx, res.x, res.y, "#ff5a78", 26, sc, 1.2);
      floatText(fx, res.x, res.y - 40 * sc, `${res.points}`, "#ff5a78", 1.1);
      flash(scenery, 0.4, "255,70,110");
      shake(fx, 0.55);
      hitStop = Math.max(hitStop, 80);
      if (sound) sfx.storm();
      buzz([40, 30, 60]);
      break;
    case "shielded":
      ring(fx, res.x, res.y, "#8cff9e", 140, sc, 500);
      burst(fx, res.x, res.y, "#8cff9e", 16, sc);
      floatText(fx, res.x, res.y - 40 * sc, "Blocked!", "#8cff9e", 1);
      if (sound) sfx.shielded();
      buzz(20);
      break;
    default: // miss
      if (sound) sfx.miss();
      burst(fx, x, y, "rgba(255,255,255,0.6)", 4, sc, 0.4);
  }
}

function popFx(res, sc, sound) {
  const color = KIND_COLOR[res.kind] || "#ffffff";
  const big = res.kind === "gold" || res.kind === "armored";
  burst(fx, res.x, res.y, color, big ? 30 : res.kind === "swarm" ? 8 : 16, sc, big ? 1.3 : 1);
  ring(fx, res.x, res.y, color, big ? 110 : 70, sc, big ? 420 : 300);
  floatText(fx, res.x, res.y - (res.target?.r ?? 30), `+${res.points}`, color, big ? 1.2 : res.kind === "swarm" ? 0.75 : 1);
  if (big) {
    hitStop = Math.max(hitStop, 45);
    shake(fx, 0.12);
    buzz(15);
  } else {
    buzz(6);
  }
  if (!sound) return;
  const streak = run ? run.stats.streak : 0;
  if (res.kind === "gold") sfx.gold();
  else if (res.kind === "swarm") sfx.swarm(streak);
  else if (res.kind === "chain") sfx.chainStep(res.order ?? 0);
  else {
    if (res.kind === "armored") sfx.crack();
    sfx.pop(streak);
  }
}

function demoFx(res, sc) {
  if (res.type === "hit") burst(fx, res.x, res.y, KIND_COLOR[res.kind] || "#fff", 10, sc);
  else if (res.type === "core") burst(fx, res.x, res.y, "#ffe26b", 10, sc);
}

function bossDownFx(r, bonus, sound) {
  const b = r.boss;
  for (let i = 0; i < 5; i++) burst(fx, b.x + (Math.random() - 0.5) * b.r, b.y + (Math.random() - 0.5) * b.r * 0.6, i % 2 ? "#ffe26b" : "#c8b8ff", 30, r.bounds.scale, 1.6);
  ring(fx, b.x, b.y, "#ffffff", 320, r.bounds.scale, 900);
  flash(scenery, 0.8, "255,255,255");
  shake(fx, 1);
  hitStop = 180;
  banner("Tempest down!", 1500);
  floatText(fx, b.x, b.y, `+${fmt(bonus)} bonus`, "#ffe26b", 1.5);
  confetti(fx, W, 120, r.bounds.scale);
  if (sound) sfx.bossDown();
  buzz([80, 40, 120, 40, 200]);
  setSky(scenery, "dawn");
}

function bumpCombo() {
  const el = byId("hudCombo");
  el.classList.remove("bump");
  void el.offsetWidth;
  el.classList.add("bump");
}

window.addEventListener("pointerdown", onPointer, { passive: false });

function pressedLate() {
  // buttons always work: skip the "ignore late cloud taps" guard
  session = { ...session, since: Math.min(session.since, performance.now() - 2000) };
}

byId("resNext").addEventListener("click", e => {
  e.stopPropagation();
  unlockAudio();
  pressedLate();
  const action = byId("resNext").dataset.action;
  const now = performance.now();
  if (action === "next") {
    const idx = LEVELS.findIndex(l => l.id === session.levelId);
    dispatch({ type: "next", now, levelId: LEVELS[idx + 1].id });
  } else if (action === "back") dispatch({ type: "back", now });
  else dispatch({ type: "tap", now });
});
byId("resRetry").addEventListener("click", e => {
  e.stopPropagation();
  pressedLate();
  dispatch({ type: "retry", now: performance.now(), levelId: session.levelId });
});
byId("levelsBtn").addEventListener("click", e => {
  e.stopPropagation();
  unlockAudio();
  sfx.ui();
  dispatch({ type: "openLevels", now: performance.now() });
});
byId("levelsBack").addEventListener("click", () => {
  sfx.ui();
  dispatch({ type: "back", now: performance.now() });
});
byId("levelGrid").addEventListener("click", e => {
  const card = /** @type {HTMLElement} */ (e.target).closest(".lv-card");
  if (!card) return;
  unlockAudio();
  const i = Number(card.dataset.index);
  if (!isUnlocked(progress, i)) {
    sfx.wrong();
    buzz(30);
    card.classList.remove("nope");
    void card.offsetWidth;
    card.classList.add("nope");
    dispatch({ type: "tap", now: performance.now() });
    return;
  }
  sfx.ui();
  dispatch({ type: "startLevel", now: performance.now(), levelId: card.dataset.level });
});
byId("pauseBtn").addEventListener("click", e => {
  e.stopPropagation();
  pause();
});
byId("resumeBtn").addEventListener("click", e => {
  e.stopPropagation();
  unlockAudio();
  resumeAudio();
  dispatch({ type: "resume", now: performance.now() });
});
byId("quitBtn").addEventListener("click", e => {
  e.stopPropagation();
  dispatch({ type: "quit", now: performance.now() });
});

function pause() {
  if (session.state === S.PLAYING || session.state === S.COUNTDOWN) dispatch({ type: "pause", now: performance.now() });
}

document.addEventListener("contextmenu", e => e.preventDefault());
document.addEventListener("gesturestart", e => e.preventDefault());
document.addEventListener("dblclick", e => e.preventDefault());
addEventListener("keydown", e => {
  if (e.key === "O" && e.shiftKey) return toggleOperator(true);
  if (e.key === "Escape" && opOpen) return toggleOperator(false);
  if (opOpen) return;
  const now = performance.now();
  if (session.state === S.NAME) {
    e.preventDefault();
    if (e.key === "Backspace") pressKey("DEL");
    else if (e.key === "Enter") pressKey("OK");
    else if (e.key === "Escape") pressKey("SKIP");
    else if (e.key.length === 1) pressKey(e.key.toUpperCase());
    return;
  }
  if (e.key === "p" || e.key === "P" || (e.key === "Escape" && session.state === S.PLAYING)) return pause();
  if (session.state === S.PAUSED) {
    if (e.key === " " || e.key === "Enter") dispatch({ type: "resume", now });
    else if (e.key === "Escape") dispatch({ type: "quit", now });
    return;
  }
  if (session.state === S.LEVELS && e.key === "Escape") return dispatch({ type: "back", now });
  if (session.state === S.ATTRACT && (e.key === "l" || e.key === "L")) return dispatch({ type: "openLevels", now });
  if (e.key === " " || e.key === "Enter") {
    unlockAudio();
    dispatch({ type: "tap", now });
  }
});

// pause (not abort) when the tablet is locked or the app is switched; the
// paused screen resets the booth by itself if nobody comes back
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pause();
    suspendAudio();
  } else {
    resumeAudio();
  }
});
addEventListener("blur", () => { if (!SOAK) pause(); });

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
  if (on && (session.state === S.PLAYING || session.state === S.COUNTDOWN || session.state === S.PAUSED)) dispatch({ type: "abort", now: performance.now() });
  byId("operator").classList.toggle("hide", !on);
  if (on) refreshOperator();
}

function refreshOperator() {
  const label = (op, text) => { document.querySelector(`[data-op="${op}"]`).textContent = text; };
  label("sound", `Sound: ${settings.sound ? "on" : "off"}`);
  label("music", `Music: ${settings.music ? "on" : "off"}`);
  label("haptics", `Vibration: ${settings.haptics ? "on" : "off"}`);
  label("unlock", `Unlock all levels: ${progress.unlockAll ? "on" : "off"}`);
  label("clearday", "Clear today's scores");
  label("clearall", "Clear ALL scores");
  label("resetlevels", "Reset level progress");
  /** @type {HTMLInputElement} */ (byId("opEvent")).value = settings.eventName || "";
  const t = topScores(scores, 1);
  byId("opInfo").textContent = `${scores.length} scores on this device · ${topScores(scores, 999, { day: today() }).length} today`
    + (t[0] ? ` · best ever ${t[0].name} ${fmt(t[0].score)}` : "") + ` · levels ★ ${totalStars(progress)}/${maxStars()} · works offline once loaded`;
  document.querySelectorAll(".opbtn.armed").forEach(b => b.classList.remove("armed"));
}

byId("operator").addEventListener("click", e => {
  const b = /** @type {HTMLElement} */ (e.target).closest("[data-op]");
  if (!b) return;
  const op = b.dataset.op;
  if (op === "close") return toggleOperator(false);
  if (op === "sound" || op === "music" || op === "haptics") {
    settings[op] = !settings[op];
    setSoundEnabled(settings.sound);
    setMusicEnabled(settings.music);
    store.saveSettings(settings);
  } else if (op === "unlock") {
    progress = { ...progress, unlockAll: !progress.unlockAll };
    store.saveProgress(progress);
    renderStarCount();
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
  } else if (op === "clearday" || op === "clearall" || op === "resetlevels") {
    if (!b.classList.contains("armed")) { // two taps to confirm
      document.querySelectorAll(".opbtn.armed").forEach(x => x.classList.remove("armed"));
      b.classList.add("armed");
      b.textContent = "Tap again to confirm";
      return;
    }
    if (op === "resetlevels") {
      progress = store.resetProgress();
      renderStarCount();
    } else {
      scores = SOAK ? [] : store.clearScores(op === "clearday" ? today() : null);
      renderPanel();
    }
  }
  refreshOperator();
});
byId("opEvent").addEventListener("input", e => {
  settings.eventName = /** @type {HTMLInputElement} */ (e.target).value.slice(0, 48);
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
  settings = store.loadSettings();
  applyEventName();
  if (session.state === S.ATTRACT) renderPanel();
});

// ---------------------------------------------------------------- run end
function finishRun(summary, now) {
  lastSummary = summary;
  soakStats.runs++;
  const level = currentLevel();
  if (session.mode === MODE.LEVEL) {
    const stars = starsFor(level, summary);
    const rec = recordLevel(progress, level.id, summary.score, stars);
    progress = rec.progress;
    if (!SOAK) store.saveProgress(progress);
    lastLevelResult = { stars, grade: gradeFor(stars, summary.score, level), newBest: rec.newBest, unlocked: rec.unlocked };
    dispatch({ type: "runEnded", now, qualifies: false });
  } else {
    dispatch({ type: "runEnded", now, qualifies: qualifies(scores, summary.score, { day: today() }) });
  }
}

// ---------------------------------------------------------------- main loop
let last = performance.now();
let lastCount = 0;
const lastHud = { score: -1, streak: -1, secs: -1, wave: null, powers: "", hp: -1 };
const perf = { sum: 0, n: 0 };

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

  if (session.state === S.NAME && session.timedOut) saveName(true);

  if (session.state === S.ATTRACT) {
    if (now - panelSince > 6500) {
      panelIndex++;
      panelSince = now;
      renderPanel();
    }
    if (!demo && now - session.lastInput > KIOSK.attractDemoAfterMs) {
      demo = { run: createRun({ seed: randomSeed(), bounds: bounds(), level: CHALLENGE }), bot: createBot(randomSeed(), SKILLS.good) };
    }
    if (demo) {
      step(demo.run, dt);
      for (const [x, y] of demo.bot.decide(demo.run)) handleTap(demo.run, x, y, false);
      if (demo.run.over) demo = null;
    }
    if (SOAK && now - session.since > 1500 / SPEED) {
      if (SOAK_LEVELS) dispatch({ type: "openLevels", now });
      else dispatch({ type: "tap", now });
    }
  }

  if (SOAK && session.state === S.LEVELS && now - session.since > 600 / SPEED) {
    const id = LEVELS[soakStats.runs % LEVELS.length].id;
    progress = { ...progress, unlockAll: true };
    dispatch({ type: "startLevel", now, levelId: id });
  }

  if (session.state === S.COUNTDOWN) {
    const left = Math.ceil((COUNTDOWN_MS - (now - session.since)) / (COUNTDOWN_MS / 3));
    if (left !== lastCount && left > 0) {
      lastCount = left;
      const el = byId("countNum");
      el.textContent = `${left}`;
      el.classList.remove("beat");
      void el.offsetWidth;
      el.classList.add("beat");
      sfx.tick();
      buzz(10);
    }
  }

  if (session.state === S.PLAYING && run) {
    if (SOAK) {
      run.bot ??= createBot(randomSeed(), SKILLS.good);
      for (const [x, y] of run.bot.decide(run)) handleTap(run, x, y, false);
    }
    if (hitStop > 0) {
      hitStop -= rawDt;
    } else {
      const evs = step(run, dt);
      for (let i = 0; i < evs.length; i++) runEvent(evs[i], now);
    }
    if (run && session.state === S.PLAYING) updateHud(run, now);
  }

  if (SOAK && session.state === S.RESULTS && now - session.since > 2500 / SPEED) dispatch({ type: "tap", now });
  if (SOAK && session.state === S.NAME && now - session.since > 800 / SPEED) {
    name = "SOAK BOT";
    saveName(false);
  }

  gust.alpha = Math.max(0, gust.alpha - rawDt / 1100);
  draw(now, rawDt);
  adapt(rawDt);
  if (SOAK) soakReport(rawDt);
}

function runEvent(ev, now) {
  const sc = run.bounds.scale;
  switch (ev.type) {
    case "wave":
      if (ev.wave.sky) setSky(scenery, ev.wave.sky);
      if (ev.wave.name) banner(ev.wave.name);
      sfx.wave();
      if (run.level === CHALLENGE) setMusicIntensity(run.level.waves.indexOf(ev.wave));
      break;
    case "gustWarn":
      gust = { dir: ev.dir, alpha: 1 };
      sfx.gustWarn();
      break;
    case "gust":
      shake(fx, 0.12);
      buzz(15);
      break;
    case "powerEnd":
      sfx.powerEnd();
      break;
    case "chainBreak":
      floatText(fx, W / 2, run.bounds.top + 50 * sc, "Chain broken", "#7ff1ff", 0.8);
      break;
    case "bolt":
      flash(scenery, 0.12, "200,180,255");
      sfx.bolt();
      break;
    case "bossPhase":
      banner(`Tempest phase ${ev.phase}!`, 1200);
      flash(scenery, 0.35, "255,60,120");
      shake(fx, 0.6);
      sfx.bossPhase();
      buzz([60, 40, 60]);
      break;
    case "end":
      finishRun(ev.summary, now);
      break;
    default:
      break;
  }
}

function updateHud(r, now) {
  const left = remainingMs(r);
  const secs = Math.ceil(left / 1000);
  byId("hudTime").style.transform = `scaleX(${(left / r.level.durationMs).toFixed(4)})`;
  const streak = r.stats.streak;
  const mult = comboMultiplier(streak);
  byId("hudComboBar").style.transform = `scaleX(${mult >= 4 ? 1 : ((streak % 5) / 5).toFixed(2)})`;
  if (r.stats.score !== lastHud.score) {
    lastHud.score = r.stats.score;
    byId("hudScore").textContent = fmt(r.stats.score);
  }
  if (streak !== lastHud.streak) {
    lastHud.streak = streak;
    const el = byId("hudCombo");
    el.textContent = `x${mult}`;
    el.dataset.hot = mult >= 3 ? "2" : mult >= 2 ? "1" : "0";
    if (session.mode === MODE.LEVEL) setMusicIntensity(streak >= 30 ? 3 : streak >= 15 ? 2 : streak >= 5 ? 1 : 0);
  }
  if (secs !== lastHud.secs || r.wave !== lastHud.wave) {
    if (secs !== lastHud.secs && secs <= 5 && secs > 0 && now - lastBeat > 500) {
      lastBeat = now;
      sfx.heartbeat();
    }
    lastHud.secs = secs;
    lastHud.wave = r.wave;
    const title = r.level === CHALLENGE ? r.wave.name : r.level.name;
    byId("hudPhase").textContent = `${title} · ${secs}s`;
    byId("hudTime").parentElement.classList.toggle("low", left < 10_000);
  }
  const p = r.powers;
  const key = `${p.slowUntil ? Math.ceil((p.slowUntil - r.elapsed) / 1000) : 0}|${p.magnetUntil ? Math.ceil((p.magnetUntil - r.elapsed) / 1000) : 0}|${isShielded(r) ? 1 : 0}`;
  if (key !== lastHud.powers) {
    lastHud.powers = key;
    const chips = [];
    if (p.slowUntil) chips.push(`<span class="chip slow">⏳ ${Math.ceil((p.slowUntil - r.elapsed) / 1000)}s</span>`);
    if (p.magnetUntil) chips.push(`<span class="chip magnet">🧲 ${Math.ceil((p.magnetUntil - r.elapsed) / 1000)}s</span>`);
    if (isShielded(r)) chips.push("<span class=\"chip shield\">🛡 Shield</span>");
    byId("hudPowers").innerHTML = chips.join("");
  }
  if (r.boss && r.boss.hp !== lastHud.hp) {
    lastHud.hp = r.boss.hp;
    byId("hudBossHp").style.transform = `scaleX(${Math.max(0, r.boss.hp / r.boss.maxHp).toFixed(3)})`;
  }
}

function draw(now, dt) {
  const r = session.state === S.PLAYING || session.state === S.PAUSED || session.state === S.COUNTDOWN ? run
    : session.state === S.ATTRACT && demo ? demo.run : null;
  const windX = r ? r.wind.x : 0;
  drawSky(g, W, H, scenery, session.state === S.PAUSED ? 0 : dt, windX);
  const sc = uiScale();
  updateShake(fx, dt, sc);
  g.save();
  if (fx.sx || fx.sy) g.translate(fx.sx, fx.sy);
  if (r) {
    if (session.state === S.ATTRACT) g.globalAlpha = 0.55;
    drawRun(g, r, DPR, now);
    g.globalAlpha = 1;
    if (r === run) drawGustArrow(g, W, H, gust.dir, gust.alpha * (0.5 + 0.5 * Math.sin(now / 70)), r.bounds.scale);
  }
  drawFx(g, fx, session.state === S.PAUSED ? 0 : dt, sc);
  g.restore();
  drawFlash(g, W, H, scenery, dt);
}

// adaptive quality: if frames run long during play, drop the pixel ratio
function adapt(dt) {
  if (session.state !== S.PLAYING || SOAK) return;
  perf.sum += dt;
  perf.n++;
  if (perf.n < 180) return;
  const avg = perf.sum / perf.n;
  perf.sum = perf.n = 0;
  if (avg > 21 && dprCap > 1) {
    dprCap = Math.max(1, dprCap - 0.5);
    fx.density = Math.max(0.5, fx.density - 0.25);
    clearSprites();
    resize();
  }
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
  const p = /** @type {any} */ (performance);
  return p.memory ? p.memory.usedJSHeapSize : null;
}

function soakReport(dt) {
  soakStats.frames++;
  const fps = 1000 / Math.max(1, dt);
  soakStats.fpsSum += fps;
  soakStats.fpsN++;
  if (soakStats.frames > 120) soakStats.fpsMin = Math.min(soakStats.fpsMin, fps);
  if (soakStats.frames % 30) return;
  const live = liveCount(fx);
  const heap = heapBytes();
  const mem = heap == null ? "n/a" : `${(heap / 1048576).toFixed(1)} MB`;
  const mins = ((performance.now() - soakStats.started) / 60000).toFixed(1);
  const el = byId("soak");
  el.classList.remove("hide");
  el.textContent = `SOAK x${SPEED}${SOAK_LEVELS ? " levels" : ""} · ${mins} min\nruns ${soakStats.runs} · ${session.state} · ${session.levelId}\nfps avg ${(soakStats.fpsSum / soakStats.fpsN).toFixed(0)} min ${soakStats.fpsMin === Infinity ? "-" : soakStats.fpsMin.toFixed(0)}\nparticles ${live} · targets ${run ? run.targets.length : 0}\nheap ${mem} · errors ${soakStats.errors}`;
  window["__skyrunSoak"] = { ...soakStats, state: session.state, live, heap };
}

// ---------------------------------------------------------------- boot
buildKeyboard();
applyEventName();
enter(S.ATTRACT, null);
requestAnimationFrame(frame);

// Debug/test hook used by the browser tests (tools/smoke.mjs, tools/layout.mjs).
// noinspection JSUnusedGlobalSymbols
window["__skyrun"] = {
  get session() { return session; },
  get run() { return run; },
  get progress() { return progress; },
  dispatch: ev => dispatch({ now: performance.now(), ...ev }),
  /** jump the running round to its last few ms */
  finish() { if (run) run.elapsed = Math.max(run.elapsed, run.level.durationMs - 30); },
  setProgress(p) { progress = { ...progress, ...p }; store.saveProgress(progress); renderStarCount(); if (session.state === S.LEVELS) renderLevels(); },
  typeName(s) { for (const ch of s) pressKey(ch === " " ? " " : ch.toUpperCase()); },
  DEFAULT_NAME,
};

if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
