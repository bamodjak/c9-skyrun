// v2 browser pass: attract -> levels -> play level 1 -> results -> back;
// Challenge run -> results -> 12-char name -> attract. Runs on tablet,
// phone portrait (412x915) and phone landscape (915x412). Fails on any
// console/page error or a screen that overflows the viewport.
//   node tools/e2e-v2.mjs [baseUrl] [shotDir]
import process from "node:process";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";

const BASE = (process.argv[2] || "http://localhost:8080").replace(/\/$/, "");
const SHOTS = process.argv[3] || "/tmp/e2e-v2";
await mkdir(SHOTS, { recursive: true });
const VIEWS = [["tablet", 1180, 820], ["portrait", 412, 915], ["landscape", 915, 412]];
const problems = [];

const browser = await chromium.launch({ headless: true });
for (const [tag, w, h] of VIEWS) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: true, isMobile: tag !== "tablet", deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push("pageerror: " + e.message));
  page.on("console", m => { if (m.type() === "error") errors.push("console: " + m.text()); });
  const st = () => page.evaluate(() => window["__skyrun"].session.state);
  const waitState = async (want, ms = 6000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if ((await st()) === want) return; await page.waitForTimeout(100); }
    throw new Error(`[${tag}] expected ${want}, got ${await st()}`);
  };
  const overflow = async (sel) => page.evaluate((sel) => {
    const out = [];
    const root = document.querySelector(sel);
    if (!root) return ["missing " + sel];
    for (const el of root.querySelectorAll("button, .namebox, .lv-card")) {
      const r = el.getBoundingClientRect();
      if (r.width === 0) continue;
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
        out.push(`${el.id || el.className || el.tagName} ${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}`);
    }
    return out;
  }, sel);
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${tag}-${n}.png` });
  const playFor = async (ms) => {
    const t0 = Date.now(); let taps = 0;
    while (Date.now() - t0 < ms && (await st()) === "playing") {
      const ts = await page.evaluate(() => {
        const r = window["__skyrun"].run;
        return r ? r.targets.map(t => ({ x: t.x, y: t.y, k: t.kind, age: t.age })) : [];
      });
      const t = ts.find(x => x.k !== "storm" && x.age > 200);
      if (t) { await page.touchscreen.tap(t.x, t.y); taps++; }
      await page.waitForTimeout(60);
    }
    return taps;
  };
  try {
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.waitForTimeout(1500);
    await waitState("attract");
    await shot("1-attract");
    problems.push(...(await overflow("#attract")).map(x => `[${tag}] attract overflow ${x}`));
    // levels
    await page.click("#levelsBtn");
    await waitState("levels");
    await page.waitForTimeout(300);
    await shot("2-levels");
    problems.push(...(await overflow("#levels")).map(x => `[${tag}] levels overflow ${x}`));
    await page.click('.lv-card[data-index="0"]');
    await waitState("countdown");
    await waitState("playing", 5000);
    const taps = await playFor(6000);
    await shot("3-play");
    await page.evaluate(() => window["__skyrun"].finish());
    await waitState("results", 5000);
    await page.waitForTimeout(1400);
    await shot("4-level-results");
    problems.push(...(await overflow("#results")).map(x => `[${tag}] results overflow ${x}`));
    const stars = await page.evaluate(() => window["__skyrun"].progress);
    console.log(`[${tag}] level 1 played, taps=${taps}, progress=${JSON.stringify(stars).slice(0, 120)}`);
    await page.click("#resNext");
    await page.waitForTimeout(500);
    console.log(`[${tag}] after level resNext:`, await st());
    // back to attract
    if ((await st()) === "countdown" || (await st()) === "playing") {
      await page.evaluate(() => window["__skyrun"].dispatch({ type: "abort" }));
    }
    if ((await st()) === "levels") await page.click("#levelsBack");
    await waitState("attract");
    // Challenge
    await page.touchscreen.tap(Math.round(w / 2), Math.round(h * 0.85));
    await waitState("countdown");
    await waitState("playing", 5000);
    await playFor(5000);
    await page.evaluate(() => window["__skyrun"].finish());
    await waitState("results", 5000);
    await page.waitForTimeout(1400);
    await shot("5-challenge-results");
    await page.click("#resNext");
    await waitState("name");
    await page.waitForTimeout(300);
    // type 13 letters via the on-screen keyboard; expect 12 kept
    for (const ch of "ORBSAT LABS9X") {
      await page.click(`#kbd button[data-k="${ch}"]`);
    }
    const nameText = await page.textContent("#nameText");
    if (nameText !== "ORBSAT LABS9") problems.push(`[${tag}] name text "${nameText}" (expected 12 chars "ORBSAT LABS9")`);
    await shot("6-name");
    problems.push(...(await overflow("#name")).map(x => `[${tag}] name overflow ${x}`));
    await page.click('#kbd button[data-k="OK"]');
    await waitState("attract");
    await page.waitForTimeout(500);
    const board = await page.evaluate(() => document.getElementById("attractPanel").textContent);
    if (!board.includes("ORBSAT LABS9")) problems.push(`[${tag}] name not on attract board`);
    await shot("7-attract-after");
    console.log(`[${tag}] ok`);
  } catch (e) {
    problems.push(`[${tag}] ${e.message}`);
    await shot("error").catch(() => {});
  }
  problems.push(...errors.map(e => `[${tag}] ${e}`));
  await ctx.close();
}
await browser.close();
if (problems.length) { console.log("PROBLEMS:\n" + problems.join("\n")); process.exit(1); }
console.log("E2E v2 PASS");
