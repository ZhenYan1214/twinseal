// Renders the README images into docs/assets/.
//   node docs/assets/src/render.cjs            diagrams only
//   SITE=https://… node docs/assets/src/render.cjs --shots   also screenshots of the running site
// Needs playwright-core (npm i -g playwright-core, or NODE_PATH to a copy) and Chrome or Edge (CHROME=path).
// ONLY=problem,compare renders just those cards.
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
  const settle = async () => {
    await page.waitForFunction(() => !document.querySelector(".spinner"), null, { timeout: 90_000 });
    await page.waitForTimeout(700);
  };

  // 1. the Playground, as a visitor first sees it
  await page.goto(`${SITE}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: tmp("hero") });
  await framed(browser, tmp("hero"), SHOWN_URL, "screen-playground.png");

  // 2. two attacks, and the vault's answer to the second (the Grok replay)
  await page.getByRole("button", { name: /Pay a stranger/ }).first().click();
  await settle();
  await page.getByRole("button", { name: /^Next:/ }).click();
  await settle();
  await page.evaluate(() => window.scrollTo(0, document.getElementById("playground").getBoundingClientRect().top + window.scrollY - 84));
  await page.waitForTimeout(600);
  await page.screenshot({ path: tmp("attacks") });
  await framed(browser, tmp("attacks"), SHOWN_URL, "screen-attacks.png");
  // the same workspace, unframed, for the banner
  await page.locator("#playground").screenshot({ path: here("shot-panel.png") });
  console.log("wrote src/shot-panel.png");

  // 3. the audit log
  await page.goto(`${SITE}/audit`, { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: tmp("audit") });
  await framed(browser, tmp("audit"), `${SHOWN_URL}/audit`, "screen-audit.png");

  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ executablePath: CHROME });
  // screenshots first: the banner shows one of them
  if (process.argv.includes("--shots")) await shots(browser);
  const only = process.env.ONLY ? process.env.ONLY.split(",") : null;
  for (const name of ["banner", "problem", "how-it-works", "architecture", "security", "results", "compare"]) if (!only || only.includes(name)) await card(browser, `${name}.html`, `${name}.png`);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
