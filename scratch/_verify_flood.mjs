// Rain command centre fit + Flood button / flood view verification.
// node scratch/_verify_flood.mjs
import { chromium } from "playwright";
import { blockHmr } from "./_vite_stub.mjs";
import fs from "fs";
const OUT = "scratch/_rain_shots";
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1366, height: 768 } });
await blockHmr(p);
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
await p.goto("http://localhost:5185/?mode=gis", { waitUntil: "domcontentloaded", timeout: 180000 });
await p.waitForFunction(() => document.getElementById("rainfall-btn") && window.__MM_SCENE__?.dataset
  && getComputedStyle(document.getElementById("ui-root")).visibility !== "hidden"
  && document.getElementById("loading")?.classList.contains("hidden"), null, { timeout: 500000, polling: 1000 });
await p.waitForTimeout(3000);
await p.evaluate(() => document.getElementById("rainfall-btn").click());
await p.waitForSelector(".rainfall-left-dock:not([hidden]) .rain-kpis", { timeout: 60000 });
await p.waitForTimeout(1200);

const fit = () => p.evaluate(() => {
  const panel = document.querySelector(".rainfall-left-dock .rainfall-panel");
  const r = panel.getBoundingClientRect();
  const lastBottom = Math.max(...[...panel.children].filter((c) => c.offsetParent).map((c) => c.getBoundingClientRect().bottom));
  const plot = document.querySelector(".rainfall-left-dock .rainfall-graph__plot").getBoundingClientRect();
  const tall = [...document.body.querySelectorAll("*")]
    .map((n) => ({ n, r: n.getBoundingClientRect() }))
    .filter(({ n, r }) => r.bottom > innerHeight + 1 && r.height > 0 && getComputedStyle(n).position !== "fixed")
    .slice(0, 4).map(({ n, r }) => `${n.tagName}.${String(n.className).slice(0, 40)}#${n.id} bottom=${Math.round(r.bottom)}`);
  return { vh: innerHeight, panel: [Math.round(r.top), Math.round(r.bottom)], contentBottom: Math.round(lastBottom), clipped: lastBottom > r.bottom + 1,
    graphH: Math.round(plot.height), pageScroll: document.documentElement.scrollHeight > innerHeight + 2, overflowing: tall };
});
for (const [w, h] of [[1366, 768], [1600, 900], [1920, 1080]]) {
  await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(1000);
  log(`FIT ${w}x${h}`, JSON.stringify(await fit()));
  await p.screenshot({ path: `${OUT}/fit-${w}x${h}.png`, timeout: 120000 });
}

// Storm at 5× so it is still running when we test Pause / Flood
await p.evaluate(() => {
  const set = (sel, v) => { const n = document.querySelector(sel); n.value = v; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); };
  set('.rainfall-left-dock [data-el="depth"]', "300");
  set('.rainfall-left-dock [data-el="dur"]', "24");
  set('.rainfall-left-dock [data-el="period"]', "168");
  set('.rainfall-left-dock [data-el="upstream"]', "400");
});
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-speed="5"]').click());
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="start"]').click());
await p.waitForTimeout(12000);
const time = () => p.evaluate(() => document.querySelector('.rainfall-left-dock [data-el="panel-time"]').textContent);
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="pause"]').click());
await p.waitForTimeout(1200);
const pa = await time();
await p.waitForTimeout(3000);
const pb = await time();
log("PAUSE holds:", pa === pb, pa, "→", pb);
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="resume"]').click());
await p.waitForTimeout(4000);
log("RESUME advances:", await time());

// Flood ON
const t0 = await time();
await p.evaluate(() => document.getElementById("flood-btn").click());
await p.waitForTimeout(6000);
const floodOn = await p.evaluate(() => ({
  floodBtnActive: document.getElementById("flood-btn").classList.contains("active"),
  floodDockOpen: !document.getElementById("flood-left-dock")?.hidden,
  rainPanelOpen: !document.querySelector(".rainfall-left-dock").hidden,
  floodView: document.querySelector(".rainfall-panel").classList.contains("is-flood-view"),
  chartTitle: document.querySelector('.rainfall-left-dock [data-el="graph-title"]').textContent,
  peak: document.querySelector('.rainfall-left-dock [data-el="graph-peak"]').textContent,
  now: document.querySelector('.rainfall-left-dock [data-el="graph-now"]').textContent,
  floodMetrics: document.querySelector(".rain-flood")?.innerText.replace(/\s+/g, " "),
  kpis: [...document.querySelectorAll(".rain-kpi")].map((k) => k.innerText.replace(/\s+/g, " ")),
  sheetVisible: !!window.__MM_SCENE__?.floodLayer?.visible,
  stats: (() => { const s = window.__MM_SCENE__?.floodLayer?.userData?.floodStats; return s ? { areaKm2: +s.areaKm2.toFixed(3), maxDepthM: +(s.maxDepthM ?? NaN).toFixed(2), cells: s.cells } : null; })(),
  inputsHidden: getComputedStyle(document.querySelector(".rain-inputs")).display === "none",
}));
log("FLOOD ON", JSON.stringify(floodOn), "time before", t0, "after", await time());
await p.screenshot({ path: `${OUT}/flood-on.png`, timeout: 120000 });
const c = await p.locator('.rainfall-left-dock [data-el="chart"]').boundingBox();
await p.mouse.move(c.x + c.width * 0.5, c.y + c.height / 2);
await p.waitForTimeout(500);
log("HOVER area:", await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-el="chart-tip"]').innerText.replace(/\n/g, " | ")));
await p.screenshot({ path: `${OUT}/flood-hover.png`, timeout: 120000 });

// Flood OFF → normal river view, simulation untouched
await p.evaluate(() => document.getElementById("flood-btn").click());
await p.waitForTimeout(3000);
log("FLOOD OFF", JSON.stringify(await p.evaluate(() => ({
  floodBtnActive: document.getElementById("flood-btn").classList.contains("active"),
  rainPanelOpen: !document.querySelector(".rainfall-left-dock").hidden,
  floodView: document.querySelector(".rainfall-panel").classList.contains("is-flood-view"),
  chartTitle: document.querySelector('.rainfall-left-dock [data-el="graph-title"]').textContent,
  sheetVisible: !!window.__MM_SCENE__?.floodLayer?.visible,
  status: document.querySelector('.rainfall-left-dock [data-el="status"]').textContent,
  depth: document.querySelector('.rainfall-left-dock [data-el="depth"]').value,
}))), "time", await time());
await p.screenshot({ path: `${OUT}/flood-off.png`, timeout: 120000 });
log("page errors:", errors.length ? errors.join(" | ") : "none");
await b.close();
