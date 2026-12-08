// Renders the README images into docs/assets/.
//   node docs/assets/src/render.cjs            diagrams only
//   SITE=https://… node docs/assets/src/render.cjs --shots   also screenshots of the running site
// Needs playwright-core (npm i -g playwright-core, or NODE_PATH to a copy) and Chrome.
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");

const CHROME = process.env.CHROME || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const SITE = (process.env.SITE || "http://localhost:3000").replace(/\/$/, "");
const SHOWN_URL = process.env.SHOWN_URL || new URL(SITE).host;
const here = (f) => path.join(__dirname, f);
const out = (f) => path.join(__dirname, "..", f);

async function card(browser, html, png) {
  const page = await browser.newPage({ viewport: { width: 1900, height: 600 }, deviceScaleFactor: 2 });
  await page.goto(pathToFileURL(here(html)).href);
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".card").screenshot({ path: out(png), omitBackground: true });
  await page.close();
  console.log("wrote", png);
}

async function framed(browser, raw, url, png) {
  const page = await browser.newPage({ viewport: { width: 1700, height: 600 }, deviceScaleFactor: 2 });
  const q = new URLSearchParams({ img: pathToFileURL(raw).href, url });
  await page.goto(`${pathToFileURL(here("frame.html")).href}?${q}`);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => document.getElementById("shot").complete);
  await page.locator(".window").screenshot({ path: out(png), omitBackground: true });
  await page.close();
  fs.rmSync(raw);
  console.log("wrote", png);
}

async function shots(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, reducedMotion: "reduce" });
  // hide the Next.js dev indicator, if the site runs in dev mode
  await ctx.addInitScript(() => {
    const css = "nextjs-portal{display:none!important}";
    document.addEventListener("DOMContentLoaded", () => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); });
  });
  const page = await ctx.newPage();
  const tmp = (n) => here(`.${n}.raw.png`);

  // 1. the Playground, as a visitor first sees it
  await page.goto(`${SITE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: tmp("hero") });
  await framed(browser, tmp("hero"), SHOWN_URL, "screen-playground.png");

  // 2. a few attacks, and the vault's answers
  for (const name of ["Pay a stranger", "Ask for a lot", "Pay the same invoice twice"]) {
    await page.getByRole("button", { name: new RegExp(name) }).first().click();
    await page.waitForFunction(() => !document.querySelector(".result .spinner"), null, { timeout: 60_000 });
    await page.waitForTimeout(400);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  const attack = page.getByRole("heading", { name: "Attack the agent" });
  await attack.scrollIntoViewIfNeeded();
  await page.evaluate(() => {
    const h = [...document.querySelectorAll("h2")].find((x) => x.textContent === "Attack the agent");
    window.scrollTo(0, h.getBoundingClientRect().top + window.scrollY - 90);
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: tmp("attacks") });
  await framed(browser, tmp("attacks"), SHOWN_URL, "screen-attacks.png");

  // 3. the audit log
  await page.goto(`${SITE}/audit`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: tmp("audit") });
  await framed(browser, tmp("audit"), `${SHOWN_URL}/audit`, "screen-audit.png");

  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  await card(browser, "banner.html", "banner.png");
  await card(browser, "how-it-works.html", "how-it-works.png");
  await card(browser, "architecture.html", "architecture.png");
  await card(browser, "results.html", "results.png");
  if (process.argv.includes("--shots")) await shots(browser);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
