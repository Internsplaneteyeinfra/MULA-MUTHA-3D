// Rainfall command centre: fit at 3 resolutions, controls, hover, maximize, 3D response.
// node scratch/_verify_rain_panel.mjs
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
await p.waitForFunction(() => document.getElementById("rainfall-btn") && window.__MM_SCENE__?.dataset && getComputedStyle(document.getElementById("ui-root")).visibility !== "hidden" && document.getElementById("loading")?.classList.contains("hidden"), null, { timeout: 500000, polling: 1000 });
await p.waitForTimeout(4000);
await p.evaluate(() => document.getElementById("rainfall-btn").click());
await p.waitForSelector(".rainfall-left-dock:not([hidden]) .rain-kpis", { timeout: 60000 }).catch(async () => {
  console.log("DEBUG", JSON.stringify(await p.evaluate(() => { const k = document.querySelector(".rain-kpis"); const d = document.querySelector(".rainfall-left-dock"); const r = k.getBoundingClientRect(); return { dockHidden: d.hidden, dockDisplay: getComputedStyle(d).display, kpiRect: [r.width, r.height], uiVis: getComputedStyle(document.getElementById("ui-root")).visibility, panelRect: document.querySelector(".rainfall-panel").getBoundingClientRect().height }; })));
  throw new Error("panel not visible");
});
await p.waitForTimeout(1500);

const fit = () => p.evaluate(() => {
  const panel = document.querySelector(".rainfall-left-dock .rainfall-panel");
  const dock = document.querySelector(".rainfall-left-dock");
  const r = panel.getBoundingClientRect();
  const kids = [...panel.children].map((c) => c.getBoundingClientRect());
  const lastBottom = Math.max(...kids.map((k) => k.bottom));
  const plot = document.querySelector(".rainfall-left-dock .rainfall-graph__plot").getBoundingClientRect();
  const overflowEls = [...panel.querySelectorAll("*")].filter((n) => n.scrollHeight > n.clientHeight + 2 && getComputedStyle(n).overflowY !== "visible" && n.clientHeight > 0).map((n) => n.className);
  return {
    vh: innerHeight, panelTop: Math.round(r.top), panelBottom: Math.round(r.bottom), contentBottom: Math.round(lastBottom),
    clipped: lastBottom > r.bottom + 1, graphH: Math.round(plot.height), dockScroll: dock.scrollHeight > dock.clientHeight + 2,
    pageScroll: document.documentElement.scrollHeight > innerHeight + 2, scrollers: overflowEls,
    kpis: [...document.querySelectorAll(".rain-kpi")].map((k) => k.innerText.replace(/\s+/g, " ")),
  };
});

for (const [w, h] of [[1366, 768], [1600, 900], [1920, 1080]]) {
  await p.setViewportSize({ width: w, height: h });
  await p.waitForTimeout(1200);
  log(`FIT ${w}x${h}`, JSON.stringify(await fit()));
  await p.screenshot({ path: `${OUT}/ready-${w}x${h}.png`, timeout: 120000 });
}

// Inputs → start at 30× with a big storm
await p.evaluate(() => {
  const set = (sel, v) => { const n = document.querySelector(sel); n.value = v; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); };
  set('.rainfall-left-dock [data-el="depth"]', "200");
  set('.rainfall-left-dock [data-el="dur"]', "24");
  set('.rainfall-left-dock [data-el="period"]', "72");
  set('.rainfall-left-dock [data-el="distribution"]', "intermittent");
  set('.rainfall-left-dock [data-el="upstream"]', "250");
});
await p.waitForTimeout(800);
const before = await p.evaluate(() => window.__MM_SCENE__?.river?.mesh?.position?.y ?? null);
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-speed="30"]').click());
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="start"]').click());
await p.waitForTimeout(15000);
const mid = await p.evaluate(() => ({
  status: document.querySelector('.rainfall-left-dock [data-el="status"]').textContent,
  time: document.querySelector('.rainfall-left-dock [data-el="panel-time"]').textContent,
  kpis: [...document.querySelectorAll(".rain-kpi")].map((k) => k.innerText.replace(/\s+/g, " ")),
  timeline: !document.querySelector(".rainfall-timeline").hidden,
  waterY: window.__MM_SCENE__?.river?.mesh?.position?.y ?? null,
}));
log("RUNNING", JSON.stringify(mid), "water mesh y before", before);
await p.screenshot({ path: `${OUT}/running-1920.png`, timeout: 120000 });

// Hover each tab
for (const tab of ["stage", "discharge", "rain"]) {
  await p.evaluate((t) => document.querySelector(`.rainfall-left-dock [data-chart="${t}"]`).click(), tab);
  await p.waitForTimeout(500);
  const c = await p.locator('.rainfall-left-dock [data-el="chart"]').boundingBox();
  await p.mouse.move(c.x + c.width * 0.45, c.y + c.height / 2);
  await p.waitForTimeout(400);
  log("HOVER", tab, JSON.stringify(await p.evaluate(() => ({
    tip: document.querySelector('.rainfall-left-dock [data-el="chart-tip"]').innerText.replace(/\n/g, " | "),
    hidden: document.querySelector('.rainfall-left-dock [data-el="chart-tip"]').hidden,
    title: document.querySelector('.rainfall-left-dock [data-el="graph-title"]').textContent,
    now: document.querySelector('.rainfall-left-dock [data-el="graph-now"]').textContent,
    peak: document.querySelector('.rainfall-left-dock [data-el="graph-peak"]').textContent,
  }))));
  await p.screenshot({ path: `${OUT}/hover-${tab}.png`, timeout: 120000 });
}

// Pause / resume
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="pause"]').click());
await p.waitForTimeout(1500);
const t1 = await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-el="panel-time"]').textContent);
await p.waitForTimeout(3000);
const t2 = await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-el="panel-time"]').textContent);
log("PAUSE holds time:", t1 === t2, t1, t2);
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="resume"]').click());
await p.waitForTimeout(4000);
log("RESUME advances:", await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-el="panel-time"]').textContent));

// Maximize
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="maximize"]').click());
await p.waitForTimeout(1000);
log("MAXIMIZE open:", await p.evaluate(() => !document.querySelector(".rainfall-graph-modal").hidden));
await p.screenshot({ path: `${OUT}/maximized.png`, timeout: 120000 });
await p.evaluate(() => document.querySelector('.rainfall-graph-modal [data-act="close-graph"]')?.click());

// Reset
await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-act="reset"]').click());
await p.waitForTimeout(2000);
log("RESET", JSON.stringify(await p.evaluate(() => ({
  status: document.querySelector('.rainfall-left-dock [data-el="status"]').textContent,
  time: document.querySelector('.rainfall-left-dock [data-el="panel-time"]').textContent,
}))));
log("page errors:", errors.length ? errors.join(" | ") : "none");
await b.close();
