// Silt dashboard vertical layout audit at 4 resolutions: section heights, clipping, 3D share,
// P1–P4 inside the 3D view, collapse keeps state. node scratch/_measure_silt_layout.mjs
import { chromium } from "playwright";
import { blockHmr } from "./_vite_stub.mjs";
import fs from "fs";
const OUT = "scratch/_silt_layout_shots";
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
  window.__siltPts = [mk(a, 1), mk(c, 1), mk(c, -1), mk(a, -1)];
  sc.loadSiltAnalysisPoints(window.__siltPts);
});
await p.waitForFunction(() => document.querySelectorAll("#silt-month-volume .silt-hist-bar").length >= 12, null, { timeout: 900000, polling: 2000 });
await p.waitForTimeout(1500);
log("series loaded");

const measure = () => p.evaluate(() => {
  const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), Math.round(r.height)]; };
  const dash = document.getElementById("silt-pro-dashboard");
  const body = dash.querySelector(".silt-dash-body");
  const top = document.querySelector(".silt-pro-top-bar").getBoundingClientRect();
  const d = dash.getBoundingClientRect();
  const canvas = document.getElementById("scene");
  const c = canvas.getBoundingClientRect();
  const visBottom = Math.min(innerHeight, d.bottom, body.getBoundingClientRect().bottom);
  const cards = [...document.querySelectorAll("#silt-compare .silt-compare-card")];
  const clippedCards = cards.filter((k) => k.getBoundingClientRect().bottom > visBottom + 1).length;
  const cardOverflow = cards.filter((k) => [...k.children].some((ch) => ch.scrollWidth > ch.clientWidth + 1)).length;
  // P1–P4 projected into the 3D canvas
  const sc = window.__MM_SCENE__, cam = sc.cameraSystem?.getCamera?.() || sc.camera;
  let ptsIn = null;
  if (cam) {
    const V = cam.position.constructor;
    cam.updateMatrixWorld();
    ptsIn = (window.__siltPts || []).map((q) => {
      const y = sc.river?.dtmHeightAt?.(q.x, q.z) ?? 0;
      const v = new V(q.x, y, q.z).project(cam);
      return Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1;
    });
  }
  const avail = innerHeight - top.bottom;
  return {
    vh: innerHeight,
    header: [Math.round(top.top), Math.round(top.bottom), Math.round(top.height)],
    view3D: [Math.round(c.top), Math.round(c.bottom), Math.round(c.height), Math.round(100 * c.height / avail) + "%"],
    dash: [Math.round(d.top), Math.round(d.bottom), Math.round(d.height)],
    head: R(dash.querySelector(".silt-dash-head")),
    kpis: R(document.getElementById("silt-summary")),
    controls: R(dash.querySelector(".silt-controls")),
    areas: R(document.getElementById("silt-hist-areas")), years: R(document.getElementById("silt-hist-years")),
    months: R(document.getElementById("silt-hist-months")), play: R(document.getElementById("silt-play")),
    charts: R(dash.querySelector(".silt-spatial-panel")),
    chartSvg: R(dash.querySelector("#silt-month-volume svg")),
    compare: R(document.getElementById("silt-compare")),
    bodyClipped: body.scrollHeight > body.clientHeight + 2,
    dashBelowViewport: d.bottom > innerHeight + 1,
    cards: cards.length, clippedCards, cardOverflow,
    pageScroll: document.documentElement.scrollHeight > innerHeight + 2,
    ptsIn,
  };
});

const sizes = [[1920, 1080], [1863, 1032], [1600, 900], [1366, 768]];
for (const [w, h] of sizes) {
  await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/expanded-${w}x${h}.png`, timeout: 120000 }); // paints a frame: transition runs
  await p.waitForTimeout(700);
  await p.screenshot({ path: `${OUT}/expanded-${w}x${h}.png`, timeout: 120000 });
  log(`FIT ${w}x${h}`, JSON.stringify(await measure()));
}
// Maximize the volume chart: redrawn at the modal size, then restored
await p.evaluate(() => document.querySelector("[data-silt-max='volume']").click());
await p.waitForTimeout(400);
await p.screenshot({ path: `${OUT}/max-volume-1366.png`, timeout: 120000 });
await p.waitForTimeout(400);
log("MAX", JSON.stringify(await p.evaluate(() => {
  const host = document.querySelector("#silt-chart-modal #silt-month-volume"), svg = host?.querySelector("svg");
  const yl = svg?.querySelector(".silt-hist-ylabel")?.getBoundingClientRect(), tk = svg?.querySelector(".silt-hist-tick")?.getBoundingClientRect();
  return { inModal: !!host, host: host && [host.clientWidth, host.clientHeight], viewBox: svg?.getAttribute("viewBox"), ylabelRight: yl && Math.round(yl.right), tickLeft: tk && Math.round(tk.left) };
})));
await p.keyboard.press("Escape");
await p.waitForTimeout(600);
await p.screenshot({ path: `${OUT}/expanded-1366-after-max.png`, timeout: 120000 });
log("RESTORED", JSON.stringify(await p.evaluate(() => {
  const host = document.querySelector("#silt-pro-dashboard #silt-month-volume"), svg = host?.querySelector("svg");
  const yl = svg?.querySelector(".silt-hist-ylabel"), tk = svg?.querySelector(".silt-hist-tick");
  return { inDash: !!host, host: host && [host.clientWidth, host.clientHeight], viewBox: svg?.getAttribute("viewBox"),
    ylabel: yl?.textContent, overlap: yl && tk ? yl.getBoundingClientRect().right > tk.getBoundingClientRect().left : null,
    classLabel: document.querySelector("#silt-month-class .silt-hist-ylabel")?.textContent };
})));
// Collapse at 1366: state kept, 3D grows, no refetch
const st = () => p.evaluate(() => ({ m: document.querySelector(".silt-month-btn.active")?.textContent, y: document.querySelector(".silt-year-btn.active")?.textContent, k: document.getElementById("silt-summary").innerText.length }));
const s0 = await st(), f0 = rasterFetches;
await p.evaluate(() => document.querySelector("[data-silt='toggle-dashboard']").click());
await p.waitForTimeout(1000);
const col = await measure();
log("COLLAPSED 1366", JSON.stringify({ view3D: col.view3D, dash: col.dash, ptsIn: col.ptsIn }));
await p.screenshot({ path: `${OUT}/collapsed-1366x768.png`, timeout: 120000 });
await p.evaluate(() => document.querySelector("[data-silt='toggle-dashboard']").click());
await p.waitForTimeout(1000);
const s1 = await st();
log("STATE KEPT", JSON.stringify(s0) === JSON.stringify(s1), "refetches", rasterFetches - f0);
log("ERRORS", JSON.stringify(errors));
await b.close();
