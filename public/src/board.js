// Separate-monitor leaderboard. Reads the same on-device storage as the
// game and updates live (BroadcastChannel + storage event + 5 s poll), so it
// works with no Wi-Fi when opened on the booth computer's second screen.

import { dayKey, topScores } from "./core/leaderboard.js";
import { loadScores, loadSettings, onScoresChanged } from "./store.js";

/** @param {string} id @returns {HTMLElement} */
const byId = id => document.getElementById(id);
/** @param {number} n */
const fmt = n => Number(n).toLocaleString("en-US");
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
let latestId = null;
let lastRender = "";

function list(el, entries, emptyText) {
  el.innerHTML = entries.length
    ? entries.map((e, i) => `<li class="${e.id === latestId ? "new" : ""}"><span class="r">${i + 1}</span><span class="n">${esc(e.initials)}</span><span class="s">${fmt(e.score)}</span></li>`).join("")
    : `<li class="empty">${emptyText}</li>`;
}

function render(force = false) {
  const scores = loadScores();
  const today = topScores(scores, 10, { day: dayKey(Date.now()) });
  const all = topScores(scores, 10);
  const key = JSON.stringify([today, all, latestId]);
  if (!force && key === lastRender) return;
  lastRender = key;
  list(byId("today"), today, "No scores yet today. Be the first!");
  list(byId("alltime"), all, "No scores yet.");
  const s = loadSettings();
  byId("eventName").textContent = s.eventName || "Cloud9 booth · fan challenge";
  const latest = latestId && scores.find(e => e.id === latestId);
  byId("latest").textContent = latest ? `Latest run: ${latest.initials} scored ${fmt(latest.score)}` : "Play on the booth tablet · 75 seconds · beat the top score";
}

onScoresChanged(msg => {
  if (msg.latestId !== undefined) latestId = msg.latestId;
  render(true);
});
setInterval(render, 5000);
setInterval(() => { byId("clock").textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }, 1000);
render(true);
