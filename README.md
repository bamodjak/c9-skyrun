# SkyRun

**A 75-second touch reflex run built for an esports event booth.**
Tap the clouds as fast as you can, grab the gold ones, skip the storms, and climb the day's leaderboard.

**Play it:** https://c9-skyrun.botfeather.workers.dev/
**Leaderboard screen (second monitor):** https://c9-skyrun.botfeather.workers.dev/board

Made by Orbsat Labs for the Cloud9 x JetBrains "Sky's The Limit" Hackathon 2026, Category 3 (Event Mini Game).
An original fan game: all names, art and sounds are original and generated in code. Not affiliated with or endorsed by any game publisher.

![Attract screen](docs/screenshots/attract.png)

| Storm Front | Results | Live leaderboard screen |
|---|---|---|
| ![Gameplay](docs/screenshots/gameplay-storm.png) | ![Results](docs/screenshots/results.png) | ![Leaderboard](docs/screenshots/leaderboard-screen.png) |

## How it plays

- **One control: tap.** Works with a finger on a tablet, a mouse, or Space/Enter on a keyboard. No tutorial needed: the attract screen shows three icons and a demo plays itself.
- **75 seconds, three phases.** *Lift-off* (big, slow clouds), *Jet Stream* (smaller, faster, first storms), *Storm Front* (drifting targets, more storms, gold clouds).
- **Score = speed.** A hit is worth 100 points plus up to 150 for reacting instantly. Five hits in a row raise the combo multiplier (x1.5, x2 ... up to x3). Gold clouds triple the base. Tapping a storm costs 250 points and the streak; letting a cloud escape or tapping empty sky also breaks the streak.
- **A real gamer skill.** It trains target acquisition plus *target discrimination* (don't shoot the wrong thing) under rising pressure. The results screen shows average reaction time, fastest tap, accuracy, best streak, gold clouds and storms hit, so fans leave with numbers they can compare.

## Built for the booth

| Booth need | What SkyRun does |
|---|---|
| Keep the line moving | Fixed 75 s run; 3 s countdown; results screen auto-returns after 15 s idle |
| Clean reset between players | Every run is a fresh state object built from a new seed; the session is a pure state machine that always returns to the attract screen (unit-tested over 1,000 simulated players) |
| Walk-aways | Idle timeouts on results (15 s) and initials (25 s); a qualifying score is saved as `FAN` if the player leaves |
| Sustained use | Fixed-size particle pool, bounded target counts, frame time clamped (a frozen tab can't skip the game), error recovery back to attract, and a built-in soak mode (`?soak=1&speed=8`) that plays itself forever and shows FPS, heap and error count |
| Local live leaderboard, no Wi-Fi | Scores live on the device (localStorage). `/board` is a full-screen leaderboard for a second monitor on the same machine and updates live (BroadcastChannel + storage events). A service worker caches the game so it keeps working offline once loaded |
| Today's board vs all-time | Today's top 10 and all-time top 10; only scores that make today's top 10 ask for initials |
| Family-friendly names | 3-character initials, on-screen keyboard, blocked-word filter |
| Staff controls | Long-press the top-left corner for 3 s (or Shift+O) for the operator menu: sound, fullscreen, open the leaderboard screen, export scores as CSV, clear today / clear all (two-tap confirm), set the event name shown on screen |
| Tablet kiosk | No zoom, no text selection, no context menu, screen wake lock during a run, installable web app (`?kiosk` starts fullscreen) |

## Run it

No build step and no dependencies.

```bash
node tools/serve.mjs          # http://localhost:8080  and  http://localhost:8080/board
npm test                      # unit tests (node:test)
```

Booth setup: open the game on the tablet (Add to Home Screen for fullscreen), and open `/board` on the computer that drives the big screen. If the game and the board run on the same machine (two windows, two monitors), the board updates live with no network.

Optional end-to-end check (plays a whole run in a real browser, enters initials, checks the board):

```bash
npm i --no-save playwright && npx playwright install chromium
node tools/smoke.mjs http://localhost:8080
```

## Deploy

The live site is a Cloudflare Worker with static assets (`public/`), deployed by `tools/deploy.mjs` through the Cloudflare REST API (`wrangler.toml` is included if you prefer `npx wrangler deploy`).

```bash
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... node tools/deploy.mjs
```

## Code map

```
public/                 everything the browser loads (no bundler)
  index.html            game shell + DOM screens
  board.html            second-monitor leaderboard
  src/core/             pure game logic, no DOM: tested in Node
    config.js           phases, scoring and kiosk timers in one place
    run.js              one round as data: spawn, move, expire, tap, end
    scoring.js          points, combo, stats summary
    session.js          booth flow state machine
    leaderboard.js      local leaderboard: sanitize, sort, daily/all-time, CSV
    rng.js              seeded PRNG (reproducible runs)
  src/game.js           wires core to canvas, input, sound, screens
  src/art.js            procedural sky, clouds and particles
  src/audio.js          WebAudio synth sounds (no audio files)
  src/store.js          on-device storage + live sync to the board screen
  sw.js                 offline cache
worker/index.js         Worker entry (assets + /healthz)
test/                   unit tests
tools/                  local server, deploy, browser smoke test, JetBrains check
.idea/                  shared WebStorm project settings (inspection profile, code style, run configs)
docs/jetbrains/         JetBrains inspection results
```

## JetBrains tooling

See [docs/jetbrains/README.md](docs/jetbrains/README.md) for exactly which JetBrains tool was used, how, and the results.

## License

MIT, see [LICENSE](LICENSE). Copyright © 2026 Orbsat Labs.
