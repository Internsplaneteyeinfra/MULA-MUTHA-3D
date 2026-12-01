// Silt Area Analysis redesign: header, KPIs, collapse (3D unchanged, no refetch), chart maximize,
// fit at 3 resolutions. node scratch/_verify_silt_ui.mjs
import { chromium } from "playwright";
import { blockHmr } from "./_vite_stub.mjs";
import fs from "fs";
const OUT = "scratch/_silt_shots";
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1920, height: 1080 } });
await blockHmr(p);
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
let rasterFetches = 0;
p.on("request", (r) => { if (/hydrology\/silt\/.*overlay\.png/.test(r.url())) rasterFetches++; });
await p.goto("http://localhost:5185/?mode=gis", { waitUntil: "domcontentloaded", timeout: 180000 });
await p.waitForFunction(() => document.getElementById("silt-btn") && window.__MM_SCENE__?.dataset?.corridor
  && getComputedStyle(document.getElementById("ui-root")).visibility !== "hidden"
  && document.getElementById("loading")?.classList.contains("hidden"), null, { timeout: 500000, polling: 1000 });
await p.waitForTimeout(3000);
await p.evaluate(() => document.getElementById("silt-btn").click());
await p.waitForTimeout(2000);
await p.evaluate(() => {
  const sc = window.__MM_SCENE__;
  const st = sc.dataset.corridor.stations, i = Math.floor(st.length * 0.5), a = st[i], c = st[i + 8];
  const mk = (s, k) => ({ x: s.x + (s.leftX - s.x) * 0.7 * k, z: s.z + (s.leftZ - s.z) * 0.7 * k });
  sc.loadSiltAnalysisPoints([mk(a, 1), mk(c, 1), mk(c, -1), mk(a, -1)]);
});
// Wait until the monthly series has loaded (bars drawn)
await p.waitForFunction(() => document.querySelectorAll("#silt-month-volume .silt-hist-bar").length >= 12, null, { timeout: 900000, polling: 2000 });
await p.waitForTimeout(1500);
log("series loaded; raster fetches so far", rasterFetches);

const measure = () => p.evaluate(() => {
  const dash = document.getElementById("silt-pro-dashboard");
  const body = dash.querySelector(".silt-dash-body");
  const top = document.querySelector(".silt-pro-top-bar").getBoundingClientRect();
  const d = dash.getBoundingClientRect();
  const canvas = document.querySelector("canvas#scene") || document.querySelector("canvas");
  const c = canvas.getBoundingClientRect();
  return {
    vh: innerHeight,
    header: [Math.round(top.top), Math.round(top.bottom)],
    dash: [Math.round(d.top), Math.round(d.bottom)],
    viewportGap3D: Math.round(d.top - top.bottom),
    bodyClipped: body.scrollHeight > body.clientHeight + 2,
    canvas: [Math.round(c.width), Math.round(c.height)],
    pageScroll: document.documentElement.scrollHeight > innerHeight + 2 && getComputedStyle(document.body).overflow !== "hidden",
    kpis: [...document.querySelectorAll("#silt-summary .silt-kpi")].map((k) => k.innerText.replace(/\s+/g, " ")),
    headerText: document.querySelector(".silt-pro-top-bar").innerText.replace(/\s+/g, " "),
    compareCards: document.querySelectorAll("#silt-compare .silt-compare-card").length,
    maxButtons: document.querySelectorAll("[data-silt-max]").length,
    toggles: document.querySelectorAll("[data-silt='toggle-dashboard']").length,
  };
});

for (const [w, h] of [[1920, 1080], [1600, 900], [1366, 768]]) {
  await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(1200);
  log(`FIT ${w}x${h}`, JSON.stringify(await measure()));
  await p.screenshot({ path: `${OUT}/expanded-${w}x${h}.png`, timeout: 120000 });
}

// Pick a month, then collapse / expand — state + 3D must not change, no refetch
await p.evaluate(() => document.querySelector('.silt-month-btn[data-month="5"]')?.click());
await p.waitForTimeout(800);
const before = await p.evaluate(() => ({
  month: document.querySelector(".silt-month-btn.active")?.textContent,
  year: document.querySelector(".silt-year-btn.active")?.textContent,
  kpis: document.getElementById("silt-summary").innerText,
  canvas: (() => { const c = document.querySelector("canvas"); return [c.width, c.height]; })(),
}));
const fetchBefore = rasterFetches;
await p.evaluate(() => document.querySelector("[data-silt='toggle-dashboard']").click());
await p.waitForTimeout(900);
const collapsed = await p.evaluate(() => {
  const dash = document.getElementById("silt-pro-dashboard");
  const r = dash.getBoundingClientRect();
  return { collapsed: dash.classList.contains("is-collapsed"), height: Math.round(r.height), title: dash.querySelector(".silt-dash-head h3").textContent,
    toggleTip: dash.querySelector("[data-silt='toggle-dashboard']").title,
    canvas: (() => { const c = document.querySelector("canvas"); return [c.width, c.height]; })() };
});
log("COLLAPSED", JSON.stringify(collapsed));
await p.screenshot({ path: `${OUT}/collapsed-1366.png`, timeout: 120000 });
await p.evaluate(() => document.querySelector("[data-silt='toggle-dashboard']").click());
await p.waitForTimeout(900);
const after = await p.evaluate(() => ({
  month: document.querySelector(".silt-month-btn.active")?.textContent,
  year: document.querySelector(".silt-year-btn.active")?.textContent,
  kpis: document.getElementById("silt-summary").innerText,
  canvas: (() => { const c = document.querySelector("canvas"); return [c.width, c.height]; })(),
  tip: document.querySelector("[data-silt='toggle-dashboard']").title,
}));
log("EXPANDED again: state kept", before.month === after.month && before.year === after.year && before.kpis === after.kpis,
  "| 3D canvas unchanged", JSON.stringify(before.canvas) === JSON.stringify(collapsed.canvas) && JSON.stringify(collapsed.canvas) === JSON.stringify(after.canvas),
  "| raster refetches", rasterFetches - fetchBefore, "| tip", after.tip);

// Maximize each chart, hover, close
await p.setViewportSize({ width: 1600, height: 900 });
await p.waitForTimeout(800);
for (const slot of ["spatial", "volume", "class"]) {
  await p.evaluate((s) => document.querySelector(`[data-silt-max="${s}"]`).click(), slot);
  await p.waitForTimeout(700);
  const st = await p.evaluate((s) => ({
    open: !document.getElementById("silt-chart-modal").hidden,
    inModal: !!document.querySelector(`#silt-chart-modal-body [data-chart-slot="${s}"]`),
    dashboardCollapsed: document.getElementById("silt-pro-dashboard").classList.contains("is-collapsed"),
  }), slot);
  if (slot !== "spatial") {
    const box = await p.locator(`#silt-chart-modal-body .silt-hist-svg`).boundingBox();
    if (box) await p.mouse.move(box.x + box.width * 0.42, box.y + box.height * 0.5);
    await p.waitForTimeout(500);
    st.tooltip = await p.evaluate(() => { const t = document.querySelector(".silt-chart-tooltip"); return t && !t.hidden ? t.innerText.replace(/\s+/g, " ").slice(0, 160) : null; });
  }
  await p.screenshot({ path: `${OUT}/max-${slot}.png`, timeout: 120000 });
  await p.evaluate(() => document.querySelector("[data-silt='close-chart']").click());
  await p.waitForTimeout(500);
  st.backInDashboard = await p.evaluate((s) => !!document.querySelector(`#silt-three [data-chart-slot="${s}"]`), slot);
  log("MAXIMIZE", slot, JSON.stringify(st));
}
log("page errors:", errors.length ? errors.join(" | ") : "none");
await b.close();
