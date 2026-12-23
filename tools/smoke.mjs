// End-to-end browser check of the whole booth loop:
// attract -> countdown -> 75 s run (scripted taps) -> results -> initials ->
// attract with the new score on the board, plus the separate leaderboard page.
//
//   npm i --no-save playwright && npx playwright install chromium
//   node tools/smoke.mjs [baseUrl] [screenshotDir]
//
// Default base URL is the local server (node tools/serve.mjs).
import process from "node:process";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const BASE = (process.argv[2] || "http://localhost:8080").replace(/\/$/, "");
const SHOTS = process.argv[3] || "docs/screenshots";
await mkdir(SHOTS, { recursive: true });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1180, height: 820 }, hasTouch: true });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
const state = () => page.evaluate(() => window["__skyrun"].session.state);
const expect = async (want) => {
  const got = await state();
  if (got !== want) throw new Error(`expected state ${want}, got ${got}`);
  console.log("ok:", want);
};

await page.goto(BASE + "/", { waitUntil: "load" });
await page.waitForTimeout(3500);
await expect("attract");
await page.screenshot({ path: `${SHOTS}/attract.png` });
await page.touchscreen.tap(590, 700);
await page.waitForTimeout(500);
await expect("countdown");
await page.waitForTimeout(3000);
await expect("playing");

const t0 = Date.now();
let shots = 0;
while (Date.now() - t0 < 77_000 && (await state()) === "playing") {
  const ts = await page.evaluate(() => {
    const r = window["__skyrun"].run;
    return r ? r.targets.map(t => ({ x: t.x, y: t.y, k: t.kind, age: r.elapsed - t.born, el: r.elapsed })) : [];
  });
  const t = ts.find(x => x.k !== "storm" && x.age > 280);
  if (t) await page.touchscreen.tap(t.x, t.y);
  const el = ts[0]?.el ?? 0;
  if ((shots === 0 && el > 10_000) || (shots === 1 && el > 35_000) || (shots === 2 && el > 62_000)) {
    await page.screenshot({ path: `${SHOTS}/play-${shots + 1}.png` });
    shots++;
  }
  await page.waitForTimeout(70);
}
await page.waitForTimeout(1500);
await expect("results");
await page.screenshot({ path: `${SHOTS}/results.png` });
await page.click("#resNext");
await page.waitForTimeout(500);
await expect("initials");
await page.screenshot({ path: `${SHOTS}/initials.png` });
for (const k of ["S", "K", "Y"]) await page.click(`[data-k="${k}"]`);
await page.click("[data-k=\"OK\"]");
await page.waitForTimeout(800);
await expect("attract");
const stored = JSON.parse(await page.evaluate(() => localStorage.getItem("skyrun.v1.scores")) || "[]");
if (!stored.some(e => e.initials === "SKY")) throw new Error("score was not saved");
console.log("ok: score saved", stored[0]);
await page.screenshot({ path: `${SHOTS}/attract-board.png` });

const board = await ctx.newPage();
await board.setViewportSize({ width: 1600, height: 900 });
await board.goto(BASE + "/board", { waitUntil: "load" });
await board.waitForTimeout(1000);
const rows = await board.locator("#today li").allTextContents();
if (!rows.join(" ").includes("SKY")) throw new Error("leaderboard screen did not show the score");
console.log("ok: leaderboard screen shows", rows[0]);
await board.screenshot({ path: `${SHOTS}/leaderboard-screen.png` });

await browser.close();
if (errors.length) throw new Error("page errors: " + errors.join(" | "));
console.log("SMOKE PASS");
