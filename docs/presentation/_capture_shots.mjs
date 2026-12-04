import { chromium } from "playwright";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "shots");
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
page.setDefaultTimeout(180000);

await page.goto("http://localhost:5185/?mode=gis", { waitUntil: "domcontentloaded", timeout: 120000 });

// Prefer GIS mode; if cinematic still shows, skip.
for (let i = 0; i < 40; i++) {
  const skip = page.locator('button[aria-label="Skip intro"]');
  if (await skip.count()) {
    await skip.click({ timeout: 2000 }).catch(() => {});
  }
  const ready = await page.evaluate(() => {
    const loading = document.getElementById("loading");
    const landing = document.getElementById("landing-root");
    const scene = window.__MM_SCENE__;
    const loadingGone = !loading || loading.classList.contains("hidden");
    const landingGone = !landing || landing.style.display === "none" || !landing.childElementCount;
    return !!(scene && loadingGone && (landingGone || document.querySelector(".rainfall-toggle-button, #rain-btn, [data-act], .map-ctrl")));
  }).catch(() => false);
  if (ready) break;
  await page.waitForTimeout(1500);
}

await page.waitForTimeout(4000);
await page.screenshot({ path: resolve(dir, "01-overview.png"), fullPage: false });

// Open Rain panel
const rainBtn = page.locator("#rain-btn, .rainfall-toggle-button, button:has-text('Rain')").first();
if (await rainBtn.count()) {
  await rainBtn.click().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: resolve(dir, "02-rainfall.png"), fullPage: false });
  const expand = page.locator('[data-act="expand"]').first();
  if (await expand.count()) {
    await expand.click().catch(() => {});
    await page.waitForTimeout(800);
    await page.screenshot({ path: resolve(dir, "03-rainfall-expand.png"), fullPage: false });
    await expand.click().catch(() => {});
  }
  const closeRain = page.locator('.rainfall-panel [data-act="close"]').first();
  if (await closeRain.count()) await closeRain.click().catch(() => {});
}

// Layers
const layersBtn = page.locator("#layers-btn, button:has-text('Layers')").first();
if (await layersBtn.count()) {
  await layersBtn.click().catch(() => {});
  await page.waitForTimeout(1000);
  await page.screenshot({ path: resolve(dir, "04-layers.png"), fullPage: false });
  await page.keyboard.press("Escape").catch(() => {});
}

// Flood
const floodBtn = page.locator("#flood-btn, button:has-text('Flood')").first();
if (await floodBtn.count()) {
  await floodBtn.click().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: resolve(dir, "05-flood.png"), fullPage: false });
  await floodBtn.click().catch(() => {});
}

// Silt
const siltBtn = page.locator("#silt-btn, button:has-text('Silt')").first();
if (await siltBtn.count()) {
  await siltBtn.click().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: resolve(dir, "06-silt.png"), fullPage: false });
  const closeSilt = page.locator('button:has-text("Close"), [data-act="close"]').first();
  if (await closeSilt.count()) await closeSilt.click().catch(() => {});
}

// Hotspot
const hotBtn = page.locator("#hotspot-btn, button:has-text('Hotspot')").first();
if (await hotBtn.count()) {
  await hotBtn.click().catch(() => {});
  await page.waitForTimeout(1200);
  await page.screenshot({ path: resolve(dir, "07-hotspot.png"), fullPage: false });
}

// Digital twin / charts icon if present
const dt = page.locator('[title*="Digital Twin"], [aria-label*="Digital Twin"], button:has-text("3D")').first();
if (await dt.count()) {
  await dt.click().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: resolve(dir, "08-charts.png"), fullPage: false });
  await page.keyboard.press("Escape").catch(() => {});
}

// Settings
const settings = page.locator("#settings-btn, button:has-text('Settings')").first();
if (await settings.count()) {
  await settings.click().catch(() => {});
  await page.waitForTimeout(1000);
  await page.screenshot({ path: resolve(dir, "09-settings.png"), fullPage: false });
}

await page.screenshot({ path: resolve(dir, "10-final-view.png"), fullPage: false });
await browser.close();
console.log("shots saved to", dir);
