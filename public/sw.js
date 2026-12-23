// Offline cache: once the booth tablet has loaded SkyRun, it keeps working
// with no Wi-Fi. Bump VERSION when files change.
const VERSION = "skyrun-v1";
const FILES = [
  "./", "board", "styles.css", "board.css", "icon.svg", "manifest.webmanifest",
  "src/game.js", "src/board.js", "src/art.js", "src/audio.js", "src/store.js",
  "src/core/config.js", "src/core/rng.js", "src/core/scoring.js", "src/core/run.js",
  "src/core/session.js", "src/core/leaderboard.js",
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// network first (so updates land), cache fallback (so the booth never breaks offline)
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then(c => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("./"))),
  );
});
