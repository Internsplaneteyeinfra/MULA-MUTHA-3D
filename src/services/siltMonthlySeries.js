/**
 * Complete monthly silt series (Jan–Dec, 2021–2026) for one drawn silt area.
 *
 * Source observations come from the stored monthly Silt Classification + Silt Volume rasters
 * (summarizeSiltPolygon). They are kept unchanged. Every other month is filled, in this order:
 *   1. Nearest KML observations — the month's raster exists but has no classified cells inside the
 *      area; the same raster is read over a larger search area around it.         → PREDICTED
 *   2. Temporal interpolation between observed months ≤ 3 months either side.     → PREDICTED
 *   3. Same-month historical average (≥ 2 observed years of that calendar month). → PREDICTED
 *   4. Seasonal model (yearly level × calendar-month factor) — also every month
 *      after the current month (a forecast).                                        → MODELLED ESTIMATE
 * Estimated values are never labelled OBSERVED and never turned into zero.
 *
 * Volume is the raster's silt-volume index summed over the area's cells (legend unit m³ per cell,
 * unit not independently confirmed). Average thickness = volume ÷ (cells with volume × cell area).
 */

export const SILT_YEARS = [2021, 2022, 2023, 2024, 2025, 2026];
export const SILT_STATUS = Object.freeze({
  OBSERVED: "OBSERVED",
  PREDICTED: "PREDICTED",
  MODELLED: "MODELLED ESTIMATE",
});
const CLASS_LABELS = ["Low", "Moderate", "High", "Very High"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MAX_INTERP_GAP = 3;
const NEAREST_FACTORS = [2, 3, 5, 8];

const pid = (y, m) => `${y}-${String(m).padStart(2, "0")}`;
const label = (y, m) => `${MONTH[m - 1]} ${y}`;
const fin = (v) => typeof v === "number" && Number.isFinite(v);

/** Observed values from one summarizeSiltPolygon row, or null when it has no usable cells. */
function observedFrom(row) {
  const p = row?.available ? row.polygon : null;
  if (!p || !(p.validCells > 0) || !Array.isArray(p.classes) || p.classes.some((c) => !fin(c.pct))) return null;
  const cellA = Number(row.cellAreaM2);
  const hasVol = fin(p.volumeM3) && p.volumeCells > 0 && fin(cellA) && cellA > 0;
  return {
    classes: p.classes.map((c) => c.pct),
    coveragePct: p.coveragePct,
    areaM2: p.areaM2,
    validCells: p.validCells,
    volumeM3: hasVol ? p.volumeM3 : null,
    thicknessM: hasVol ? p.volumeM3 / (p.volumeCells * cellA) : null,
  };
}

function normClasses(arr) {
  const v = arr.map((x) => (fin(x) ? Math.max(0, x) : 0));
  const s = v.reduce((a, b) => a + b, 0);
  return s > 0 ? v.map((x) => (x / s) * 100) : [25, 25, 25, 25];
}

function mean(a) {
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
}
function std(a) {
  const m = mean(a);
  return a.length > 1 ? Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1)) : null;
}

/** Scale a 4-point ring about its centroid (nearest-observation search area). */
function scaleRing(points, k) {
  const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
  const cz = points.reduce((s, p) => s + p.z, 0) / points.length;
  return points.map((p) => ({ x: cx + (p.x - cx) * k, z: cz + (p.z - cz) * k }));
}

/**
 * @param {{
 *   points: {x:number,z:number}[],
 *   byId: Map<string, object>,           // periodId → summarizeSiltPolygon result (stored months)
 *   summarize: (pts, periodId) => Promise<object>,
 *   now?: Date,
 * }} opts
 * @returns {Promise<object[]>} 72 records, index (year-2021)*12 + (month-1)
 */
export async function buildSiltMonthlySeries({ points, byId, summarize, now = new Date() }) {
  const areaM2 = [...byId.values()].find((r) => r?.available && fin(r.polygon?.areaM2))?.polygon.areaM2 ?? null;
  const nowIdx = (now.getFullYear() - SILT_YEARS[0]) * 12 + now.getMonth(); // current month index
  const recs = [];
  for (const y of SILT_YEARS) {
    for (let m = 1; m <= 12; m++) recs.push({ id: pid(y, m), year: y, month: m, idx: recs.length });
  }

  // 0. Observed (stored raster with cells inside the area) — kept unchanged.
  const partialClasses = new Map(); // idx → observed classes when the month's volume is missing
  for (const r of recs) {
    const row = byId.get(r.id);
    const o = observedFrom(row);
    if (o && fin(o.volumeM3)) {
      Object.assign(r, {
        status: SILT_STATUS.OBSERVED,
        method: "Stored monthly silt rasters (classification + volume)",
        confidence: "High",
        volumeM3: o.volumeM3,
        thicknessM: o.thicknessM,
        classes: o.classes,
        coveragePct: o.coveragePct,
        areaM2: o.areaM2,
        validCells: o.validCells,
        uncertaintyPct: 0,
      });
    } else if (o) {
      partialClasses.set(r.idx, o.classes);
    }
    r.hasRaster = !!row && row.reason !== "No classification raster";
  }

  // 1. Nearest KML observations: raster exists for the month, but no usable cells in the area.
  for (const r of recs) {
    if (r.status || !r.hasRaster || r.idx > nowIdx) continue;
    for (const k of NEAREST_FACTORS) {
      const o = observedFrom(await summarize(scaleRing(points, k), r.id));
      if (!o || !fin(o.thicknessM)) continue;
      const area = areaM2 ?? o.areaM2 / (k * k);
      const cover = Math.min(1, Math.max(0, (o.coveragePct ?? 100) / 100));
      Object.assign(r, {
        status: SILT_STATUS.PREDICTED,
        method: `Nearest KML observations · ${label(r.year, r.month)} raster read over ${k}× the area`,
        confidence: k <= 3 ? "Medium" : "Low",
        thicknessM: o.thicknessM,
        volumeM3: o.thicknessM * area * cover,
        classes: partialClasses.get(r.idx) || o.classes,
        coveragePct: o.coveragePct,
        uncertaintyPct: k <= 3 ? 25 : 40,
      });
      break;
    }
  }

  const known = () => recs.filter((r) => r.status === SILT_STATUS.OBSERVED || r.method?.startsWith("Nearest KML"));

  // 2. Temporal interpolation between observed months (≤ 3 months each side).
  const anchors = known();
  for (const r of recs) {
    if (r.status || r.idx > nowIdx) continue;
    const prev = [...anchors].reverse().find((a) => a.idx < r.idx);
    const next = anchors.find((a) => a.idx > r.idx);
    if (!prev || !next || r.idx - prev.idx > MAX_INTERP_GAP || next.idx - r.idx > MAX_INTERP_GAP) continue;
    const t = (r.idx - prev.idx) / (next.idx - prev.idx);
    const lerp = (a, b) => a + (b - a) * t;
    const vol = lerp(prev.volumeM3, next.volumeM3);
    const spread = Math.abs(next.volumeM3 - prev.volumeM3) / 2;
    Object.assign(r, {
      status: SILT_STATUS.PREDICTED,
      method: `Temporal interpolation · ${label(prev.year, prev.month)} ↔ ${label(next.year, next.month)}`,
      confidence: next.idx - prev.idx <= 2 ? "Medium" : "Low",
      volumeM3: vol,
      thicknessM: lerp(prev.thicknessM, next.thicknessM),
      classes: partialClasses.get(r.idx) || normClasses(prev.classes.map((c, i) => lerp(c, next.classes[i]))),
      uncertaintyPct: Math.max(10, vol > 0 ? (spread / vol) * 100 : 10),
    });
  }

  // 3. Same-month historical average (observed values only).
  const obs = recs.filter((r) => r.status === SILT_STATUS.OBSERVED);
  for (const r of recs) {
    if (r.status || r.idx > nowIdx) continue;
    const same = obs.filter((o) => o.month === r.month);
    if (same.length < 2) continue;
    const vols = same.map((o) => o.volumeM3);
    const vol = mean(vols);
    Object.assign(r, {
      status: SILT_STATUS.PREDICTED,
      method: `Same-month historical average · ${MONTH[r.month - 1]} of ${same.length} observed years`,
      confidence: same.length >= 4 ? "Medium" : "Low",
      volumeM3: vol,
      thicknessM: mean(same.map((o) => o.thicknessM)),
      classes: partialClasses.get(r.idx) || normClasses([0, 1, 2, 3].map((i) => mean(same.map((o) => o.classes[i])))),
      uncertaintyPct: Math.max(15, vol > 0 ? ((std(vols) ?? 0) / vol) * 100 : 15),
    });
  }

  // 4. Seasonal model: yearly level × calendar-month factor (also the forecast for future months).
  const base = recs.filter((r) => r.status && fin(r.volumeM3));
  if (base.length) {
    const overallVol = mean(base.map((r) => r.volumeM3));
    const overallTh = mean(base.map((r) => r.thicknessM).filter(fin));
    const factor = [];
    for (let m = 1; m <= 12; m++) {
      const v = base.filter((r) => r.month === m).map((r) => r.volumeM3);
      factor[m - 1] = v.length && overallVol > 0 ? mean(v) / overallVol : null;
    }
    for (let i = 0; i < 12; i++) {
      if (factor[i] != null) continue;
      let a = null;
      let b = null;
      for (let d = 1; d < 12 && (a == null || b == null); d++) {
        if (a == null && factor[(i - d + 12) % 12] != null) a = factor[(i - d + 12) % 12];
        if (b == null && factor[(i + d) % 12] != null) b = factor[(i + d) % 12];
      }
      factor[i] = a != null && b != null ? (a + b) / 2 : a ?? b ?? 1;
    }
    const classMean = normClasses([0, 1, 2, 3].map((i) => mean(base.map((r) => r.classes[i]))));
    for (const r of recs) {
      if (r.status) continue;
      const yearVals = base.filter((b) => b.year === r.year).map((b) => b.volumeM3 / (factor[b.month - 1] || 1));
      const level = mean(yearVals) ?? overallVol;
      const f = factor[r.month - 1];
      const future = r.idx > nowIdx;
      Object.assign(r, {
        status: SILT_STATUS.MODELLED,
        method: future
          ? `Seasonal forecast · ${r.year} level × ${MONTH[r.month - 1]} factor (${f.toFixed(2)})`
          : `Seasonal model · ${r.year} level × ${MONTH[r.month - 1]} factor (${f.toFixed(2)})`,
        confidence: "Low",
        volumeM3: level * f,
        thicknessM: overallVol > 0 ? overallTh * ((level * f) / overallVol) : overallTh,
        classes: partialClasses.get(r.idx) || classMean,
        uncertaintyPct: 35,
      });
    }
  }

  // Bounds, area and the observed raster to drape in 3D (nearest observed month).
  const observed = recs.filter((r) => r.status === SILT_STATUS.OBSERVED);
  for (const r of recs) {
    r.areaM2 = r.areaM2 ?? areaM2;
    const u = (r.uncertaintyPct ?? 0) / 100;
    if (fin(r.volumeM3)) {
      r.volumeLow = Math.max(0, r.volumeM3 * (1 - u));
      r.volumeHigh = r.volumeM3 * (1 + u);
    }
    if (fin(r.thicknessM)) {
      r.thicknessLow = Math.max(0, r.thicknessM * (1 - u));
      r.thicknessHigh = r.thicknessM * (1 + u);
    }
    r.classes = (r.classes || []).map((pct, i) => ({ label: CLASS_LABELS[i], pct }));
    let src = null;
    for (const o of observed) if (!src || Math.abs(o.idx - r.idx) < Math.abs(src.idx - r.idx)) src = o;
    r.sourceId = src?.id ?? null;
    r.sourceThicknessM = src?.thicknessM ?? null;
    r.scale3d = src && fin(r.thicknessM) && src.thicknessM > 0 ? r.thicknessM / src.thicknessM : 1;
  }
  return recs;
}

/** Completeness check for one or more area series. */
export function validateSiltSeries(seriesByArea) {
  const out = { areas: 0, expected: 0, records: 0, valid: 0, observed: 0, predicted: 0, modelled: 0, invalid: [] };
  for (const [area, series] of seriesByArea) {
    out.areas++;
    out.expected += SILT_YEARS.length * 12;
    for (const r of series || []) {
      out.records++;
      const ok =
        fin(r.volumeM3) && fin(r.thicknessM) && r.classes?.length === 4 && r.classes.every((c) => fin(c.pct)) &&
        Object.values(SILT_STATUS).includes(r.status) && !!r.method && !!r.confidence;
      if (!ok) {
        out.invalid.push(`${area} ${r.id}`);
        continue;
      }
      out.valid++;
      if (r.status === SILT_STATUS.OBSERVED) out.observed++;
      else if (r.status === SILT_STATUS.PREDICTED) out.predicted++;
      else out.modelled++;
    }
  }
  out.complete = out.valid === out.expected && out.records === out.expected;
  return out;
}
