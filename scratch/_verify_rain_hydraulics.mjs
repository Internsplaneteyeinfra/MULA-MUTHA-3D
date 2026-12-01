// Rainfall–discharge–hydraulic simulation in the real app: inputs, first-minute rain, routed
// 3D water = engine state, graph/metric/timeline sync, scrubbing, high upstream, recovery.
// node scratch/_verify_rain_hydraulics.mjs
import { chromium } from "playwright";
import { blockHmr } from "./_vite_stub.mjs";
import fs from "fs";
const OUT = "scratch/_rain_hyd_shots";
fs.mkdirSync(OUT, { recursive: true });
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await blockHmr(p);
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 240)));
p.on("console", (m) => { if (m.type() === "warning" && /rainfall-sim/.test(m.text())) errors.push("warn: " + m.text().slice(0, 200)); });
await p.goto("http://localhost:5185/?mode=gis", { waitUntil: "domcontentloaded", timeout: 180000 });
await p.waitForFunction(() => document.getElementById("rainfall-btn") && window.__MM_SCENE__?.dataset && getComputedStyle(document.getElementById("ui-root")).visibility !== "hidden" && document.getElementById("loading")?.classList.contains("hidden"), null, { timeout: 500000, polling: 1000 });
await p.waitForTimeout(4000);
await p.evaluate(() => document.getElementById("rainfall-btn").click());
await p.waitForSelector(".rainfall-left-dock:not([hidden]) .rain-kpis", { timeout: 60000 });
await p.waitForTimeout(1500);

log("INPUTS", JSON.stringify(await p.evaluate(() => ({
  period: !!document.querySelector('.rainfall-left-dock [data-el="period"]'),
  pattern: !!document.querySelector('.rainfall-left-dock [data-el="distribution"]'),
  durations: [...document.querySelectorAll('.rainfall-left-dock [data-el="dur"] option')].map((o) => o.textContent),
  depthRange: [document.querySelector('.rainfall-left-dock [data-el="depth"]').min, document.querySelector('.rainfall-left-dock [data-el="depth"]').max],
  distribution: document.querySelector(".rainfall-left-dock .rain-static")?.textContent,
}))));

const setInputs = (depth, dur, up) => p.evaluate(([d, h, u]) => {
  const set = (sel, v) => { const n = document.querySelector(sel); n.value = v; n.dispatchEvent(new Event("input", { bubbles: true })); n.dispatchEvent(new Event("change", { bubbles: true })); };
  set('.rainfall-left-dock [data-el="depth"]', String(d));
  set('.rainfall-left-dock [data-el="dur"]', String(h));
  set('.rainfall-left-dock [data-el="upstream"]', String(u));
}, [depth, dur, up]);
const click = (sel) => p.evaluate((s) => document.querySelector(s)?.click(), sel);
const seek = (h) => p.evaluate((t) => { const r = document.querySelector('[data-el="timeline-range"]'); r.value = String(t); r.dispatchEvent(new Event("input", { bubbles: true })); }, h);

// Everything visible at the current time, plus the engine sample it should equal.
const readState = () => p.evaluate(async () => {
  const { state } = await import("/src/state.js");
  const snap = state.rainfallSim?.lastSnap;
  const cur = snap?.current;
  const kpi = (k) => document.querySelector(`.rainfall-left-dock [data-m="${k}"]`)?.textContent;
  const sc = window.__MM_SCENE__;
  return {
    t: snap?.elapsed_hours, status: snap?.status, phase: snap?.phase,
    sample: cur && { rainMmHr: cur.rainMmHr, cumRainMm: cur.cumRainMm, qd: cur.qDirect_m3s, qch: cur.qChannelRain_m3s, Q: cur.Q_m3s, rise: cur.deltaStageM, riseRef: cur.riseVsReferenceM, wse: cur.waterSurfaceElevationM, area: cur.floodedAreaKm2 },
    sceneRise: sc.getHydrologySimulationRise?.(),
    kpis: { runoff: kpi("Runoff"), peakQ: kpi("PeakQ"), rise: kpi("dStage"), level: kpi("Stage"), flood: kpi("Flood"), vol: kpi("VolFlood"), arrive: kpi("FloodArrive"), peakFlood: kpi("FloodPeakT"), recovery: kpi("Recovery"), depth: kpi("FloodDepth") },
    accumulated: document.querySelector('.rainfall-left-dock [data-el="accumulated"]')?.textContent,
    graphNow: document.querySelector('.rainfall-left-dock [data-el="graph-now"]')?.textContent,
    graphPeak: document.querySelector('.rainfall-left-dock [data-el="graph-peak"]')?.textContent,
    timeline: [document.querySelector('[data-el="sim-date"]')?.textContent, document.querySelector('[data-el="sim-hour"]')?.textContent],
    totals: snap && (({ peakQm3s, peakQTimeHours, timeToPeakHours, peakDeltaStageM, peakFloodedAreaKm2, peakFloodTimeHours, floodArrivalHours, responseOnsetHours, recoveryHours, recessionHours, recoveryBeyondHorizon, totalHours, maxFloodDepthM, validation }) => ({ peakQm3s, peakQTimeHours, timeToPeakHours, peakDeltaStageM, peakFloodedAreaKm2, peakFloodTimeHours, floodArrivalHours, responseOnsetHours, recoveryHours, recessionHours, recoveryBeyondHorizon, totalHours, maxFloodDepthM, massResidual: validation?.massResidualM3 }))(snap.meta.totals),
    ref: snap && { refQ: snap.meta.input.referenceQM3s, up: snap.meta.input.baseflowM3s, preWse: snap.meta.assumptions.preEventWseM, width: snap.meta.assumptions.channelWidthM, flood: snap.meta.assumptions.floodMethod },
  };
});
const tabNow = async (tab) => {
  await click(`.rainfall-left-dock [data-chart="${tab}"]`);
  await p.waitForTimeout(250);
  return p.evaluate(() => document.querySelector('.rainfall-left-dock [data-el="graph-now"]')?.textContent);
};

// ── Scenario 2: 100 mm / 12 h, low upstream ──
await setInputs(100, 12, 15);
await p.waitForTimeout(600);
await click('.rainfall-left-dock [data-speed="1"]');
await click('.rainfall-left-dock [data-act="start"]');
await p.waitForTimeout(400);
await click('.rainfall-left-dock [data-act="pause"]');
await seek(1 / 60);
await p.waitForTimeout(700);
log("S2 t=1min", JSON.stringify(await readState()));
await seek(0);
await p.waitForTimeout(500);
log("S2 t=0", JSON.stringify(await readState()));
for (const h of [3, 12, 13.5, 30]) {
  await seek(h);
  await p.waitForTimeout(900);
  const st = await readState();
  const nows = {};
  for (const tab of ["stage", "discharge", "rain", "area"]) nows[tab] = await tabNow(tab);
  log(`S2 t=${h}h`, JSON.stringify({ ...st, tabsNow: nows, sceneMatchesEngine: Math.abs((st.sceneRise ?? 0) - (st.sample?.riseRef ?? 0)) < 0.002 }));
}
await click('.rainfall-left-dock [data-chart="discharge"]');
await seek(13.5);
await p.waitForTimeout(700);
await p.screenshot({ path: `${OUT}/s2-13h-discharge.png`, timeout: 120000 });
// Hover the discharge chart near the middle
const box = await p.evaluate(() => { const r = document.querySelector('.rainfall-left-dock [data-el="chart"]').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; });
await p.mouse.move(box[0] + box[2] * 0.45, box[1] + box[3] * 0.5);
await p.waitForTimeout(400);
log("HOVER discharge", JSON.stringify(await p.evaluate(() => document.querySelector('.rainfall-left-dock [data-el="chart-tip"]')?.innerText)));
await p.screenshot({ path: `${OUT}/s2-hover.png`, timeout: 120000 });
await p.mouse.move(5, 5);

// Resume → time advances; pause holds
await click('.rainfall-left-dock [data-act="resume"]');
await p.waitForTimeout(2500);
const r1 = (await readState()).t;
await click('.rainfall-left-dock [data-act="pause"]');
await p.waitForTimeout(1500);
const r2 = (await readState()).t;
await p.waitForTimeout(1500);
log("RESUME/PAUSE", JSON.stringify({ afterResume: r1, paused: r2, stillPaused: (await readState()).t === r2 }));

// ── Scenario 3: 200 mm / 24 h, high upstream (restart) ──
await click('.rainfall-left-dock [data-act="reset"]');
await p.waitForTimeout(600);
await setInputs(200, 24, 400);
await p.waitForTimeout(600);
await click('.rainfall-left-dock [data-act="start"]');
await p.waitForTimeout(400);
await click('.rainfall-left-dock [data-act="pause"]');
await seek(0);
await p.waitForTimeout(800);
log("S3 t=0 (high upstream)", JSON.stringify(await readState()));
await seek(24.4);
await p.waitForTimeout(900);
await click('.rainfall-left-dock [data-chart="stage"]');
await p.waitForTimeout(400);
const s3 = await readState();
log("S3 t=24.4h", JSON.stringify({ ...s3, sceneMatchesEngine: Math.abs((s3.sceneRise ?? 0) - (s3.sample?.riseRef ?? 0)) < 0.002 }));
await p.screenshot({ path: `${OUT}/s3-peak-stage.png`, timeout: 120000 });

// ── Scenario 5: zero rain, high upstream ──
await click('.rainfall-left-dock [data-act="reset"]');
await p.waitForTimeout(600);
await setInputs(0, 6, 400);
await p.waitForTimeout(600);
await click('.rainfall-left-dock [data-act="start"]');
await p.waitForTimeout(400);
await click('.rainfall-left-dock [data-act="pause"]');
await seek(3);
await p.waitForTimeout(800);
log("S5 zero rain high upstream", JSON.stringify(await readState()));

// Fit at 1366 × 768
await p.setViewportSize({ width: 1366, height: 768 });
await p.waitForTimeout(1200);
log("FIT 1366", JSON.stringify(await p.evaluate(() => {
  const panel = document.querySelector(".rainfall-left-dock .rainfall-panel");
  const r = panel.getBoundingClientRect();
  const last = Math.max(...[...panel.children].map((c) => c.getBoundingClientRect().bottom));
  return { bottom: Math.round(r.bottom), contentBottom: Math.round(last), clipped: last > r.bottom + 1, vh: innerHeight, plotH: Math.round(document.querySelector(".rainfall-left-dock .rainfall-graph__plot").getBoundingClientRect().height) };
})));
await p.screenshot({ path: `${OUT}/s5-1366.png`, timeout: 120000 });
log("ERRORS", JSON.stringify(errors));
await b.close();
