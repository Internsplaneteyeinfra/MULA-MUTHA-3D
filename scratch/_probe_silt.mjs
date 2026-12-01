import { chromium } from "playwright";
import { blockHmr } from "./_vite_stub.mjs";
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
await blockHmr(p);
p.on("pageerror", (e) => console.log("PAGEERROR", String(e).slice(0, 300)));
await p.goto(`http://localhost:5185/?mode=gis&silt=${Date.now()}`, { waitUntil: "domcontentloaded" });
console.log("goto done", new Date().toISOString());
await p.waitForFunction(() => typeof window.__MM_SCENE__?.setSiltAnalysisActive === "function" && window.__MM_SCENE__?.dataset?.corridor, null, { timeout: 400000 });
console.log("scene ready", new Date().toISOString());
p.on("console", (m) => { if (m.text().startsWith("[probe]")) console.log(m.text()); });
let res;
for (let attempt = 1; attempt <= 4 && !res; attempt++) {
 try {
  await p.waitForFunction(() => window.__MM_SCENE__?.dataset?.corridor, null, { timeout: 400000 });
  res = await p.evaluate(async () => {
  const { summarizeSiltPolygon } = await import("/src/scene/siltAreaAnalysis.js");
  const { SILT_CLASS_PERIODS } = await import("/src/data/siltPeriods.generated.js");
  const { buildSiltMonthlySeries, validateSiltSeries } = await import("/src/services/siltMonthlySeries.js");
  const st = window.__MM_SCENE__.dataset.corridor.stations;
  // Four 4-point areas on the water: 60 m along × 0.6 × half-width across, at 4 places along the river.
  const areaAt = (f) => {
    const i = Math.floor(st.length * f);
    const a = st[i], c = st[Math.min(st.length - 1, i + 6)];
    const mk = (s, side) => ({ x: s.x + (s.leftX - s.x) * 0.6 * side, z: s.z + (s.leftZ - s.z) * 0.6 * side });
    return [mk(a, 1), mk(c, 1), mk(c, -1), mk(a, -1)];
  };
  const areas = { A: areaAt(0.12), B: areaAt(0.38), C: areaAt(0.62), D: areaAt(0.86) };
  const out = new Map();
  const t0 = performance.now();
  for (const [id, pts] of Object.entries(areas)) {
    const rows = [];
    for (const period of SILT_CLASS_PERIODS) rows.push([period.id, await summarizeSiltPolygon(pts, period.id)]);
    console.log("[probe] area", id, "rows", rows.length, Math.round(performance.now() - t0), "ms");
    out.set(id, await buildSiltMonthlySeries({ points: pts, byId: new Map(rows), summarize: summarizeSiltPolygon }));
  }
  const v = validateSiltSeries(out);
  const methods = {};
  for (const s of out.values()) for (const r of s) { const k = r.status + " · " + r.method.split(" · ")[0]; methods[k] = (methods[k] || 0) + 1; }
  const sample = (id, pid) => { const r = out.get(id).find((x) => x.id === pid); return { id: r.id, status: r.status, method: r.method, vol: Math.round(r.volumeM3), th: +r.thicknessM.toFixed(3), cls: r.classes.map((c) => +c.pct.toFixed(1)), conf: r.confidence, unc: Math.round(r.uncertaintyPct), src: r.sourceId, scale: +r.scale3d.toFixed(2) }; };
  const zeroOrNeg = [...out.values()].flat().filter((r) => !(r.volumeM3 > 0) || !(r.thicknessM > 0)).map((r) => r.id);
  return { ms: Math.round(performance.now() - t0), v, methods, zeroOrNeg: zeroOrNeg.length, samples: [sample("A", "2024-05"), sample("A", "2024-07"), sample("B", "2023-08"), sample("C", "2026-12"), sample("D", "2021-08")] };
});
 } catch (e) { console.log("attempt", attempt, "interrupted:", String(e).slice(0, 120)); await p.waitForTimeout(5000); }
}
console.log(JSON.stringify(res, null, 1));
await b.close();
