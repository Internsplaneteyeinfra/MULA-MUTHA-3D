import { SILT_CLASS_PERIODS } from "../../data/siltPeriods.generated.js";
import { summarizeSiltPolygon } from "../../scene/siltAreaAnalysis.js";
import {
  SILT_STATUS,
  SILT_YEARS,
  buildSiltMonthlySeries,
  validateSiltSeries,
} from "../../services/siltMonthlySeries.js";

const svgIcon = (d) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const KPI_ICONS = {
  area: svgIcon('<path d="M4 7l8-4 8 4-8 4-8-4z"/><path d="M4 7v10l8 4 8-4V7"/>'),
  volume: svgIcon('<path d="M3 17c3-2 6-2 9 0s6 2 9 0"/><path d="M3 12c3-2 6-2 9 0s6 2 9 0"/><path d="M3 7c3-2 6-2 9 0s6 2 9 0"/>'),
  thickness: svgIcon('<path d="M12 3v18"/><path d="M8 7l4-4 4 4"/><path d="M8 17l4 4 4-4"/>'),
  period: svgIcon('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>'),
};

/**
 * Silt history dashboard: up to four drawn areas (A–D), each with its own complete
 * Jan–Dec series for 2021–2026 (observed / predicted / modelled — see siltMonthlySeries.js).
 */
const YEARS = SILT_YEARS;
const AREA_IDS = ["A", "B", "C", "D"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_FULL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** Low · Moderate · High · Very High (same palette as the spatial classification map). */
export const SILT_CLASS_UI_COLORS = ["#16C76A", "#F4C542", "#F58A27", "#E83D3D"];
const CLASS_COLORS = SILT_CLASS_UI_COLORS;
/** Every month is drawn in the same blue (no observed/predicted distinction shown). */
const BAR_COLOR = "#35D9FF";

let focusMonth = 11;
let selectedYear = null;
let tip = null;
let bound = false;
let activeArea = "A";
/** @type {Map<string, { points:{x:number,z:number}[], key:string, series:object[]|null, loading:boolean, token:number, error?:string }>} */
const areas = new Map();
let loadToken = 0;

const fin = (v) => typeof v === "number" && Number.isFinite(v);

function fmtM3(n) {
  return fin(n) ? Math.round(n).toLocaleString("en-IN") + " m³" : "N/A";
}
function fmtM(n) {
  return fin(n) ? n.toFixed(3) + " m" : "N/A";
}
function fmtPct(n) {
  return fin(n) ? n.toFixed(1) + "%" : "N/A";
}
function fmtM2(n) {
  return fin(n) ? Math.round(n).toLocaleString("en-IN") + " m²" : "N/A";
}
function fmtSigned(n, digits, suffix) {
  if (!fin(n)) return "N/A";
  const sign = n > 0 ? "+" : "";
  const body = digits === 0 ? Math.round(n).toLocaleString("en-IN") : n.toFixed(digits);
  return sign + body + suffix;
}
function deltaKind(n) {
  if (!fin(n) || n === 0) return "flat";
  return n > 0 ? "up" : "down";
}
function arrow(n) {
  if (!fin(n) || n === 0) return "–";
  return n > 0 ? "▲" : "▼";
}
function esc(v) {
  return String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
function current() {
  return areas.get(activeArea) || null;
}
function series() {
  return current()?.series || null;
}
function recordAt(year, month) {
  const s = series();
  if (!s) return null;
  return s[(year - YEARS[0]) * 12 + (month - 1)] || null;
}
function slots() {
  const year = selectedYear ?? 2026;
  return MONTH_SHORT.map((_, i) => recordAt(year, i + 1));
}
function selectedRecord() {
  return recordAt(selectedYear ?? 2026, focusMonth);
}

function ensureBound() {
  if (bound) return;
  const root = document.getElementById("silt-pro-dashboard");
  if (!root) return;
  bound = true;
  bindSiltChartHost(root);
}

/**
 * Month clicks, playback, area/year/month buttons and chart hover for a container.
 * Used for the dashboard and for a maximized chart overlay (same live charts, same state).
 */
export function bindSiltChartHost(root) {
  if (!root || root.dataset.siltBound) return;
  root.dataset.siltBound = "1";
  root.addEventListener("click", (event) => {
    const areaBtn = event.target.closest("[data-silt-area]");
    if (areaBtn) {
      event.stopPropagation();
      pausePlayback();
      chooseArea(areaBtn.dataset.siltArea);
      return;
    }
    const yearBtn = event.target.closest(".silt-year-btn");
    if (yearBtn) {
      event.stopPropagation();
      pausePlayback();
      chooseYear(Number(yearBtn.dataset.year));
      return;
    }
    const monthBtn = event.target.closest(".silt-month-btn");
    if (monthBtn) {
      event.stopPropagation();
      pausePlayback();
      chooseMonth(Number(monthBtn.dataset.month));
      return;
    }
    const playBtn = event.target.closest("[data-silt-play]");
    if (playBtn) {
      event.stopPropagation();
      const cmd = playBtn.dataset.siltPlay;
      if (cmd === "play") startPlayback();
      else if (cmd === "pause") pausePlayback();
      else if (cmd === "prev") { pausePlayback(); stepMonth(-1); }
      else if (cmd === "next") { pausePlayback(); stepMonth(1); }
      return;
    }
    const hit = event.target.closest("[data-hist-month]");
    if (!hit) return;
    event.stopPropagation();
    pausePlayback();
    chooseMonth(Number(hit.dataset.histMonth) + 1);
  });
  root.addEventListener("mousemove", (event) => {
    const hit = event.target.closest("[data-hist-month]");
    if (!hit || !tip) return;
    tip.showTT(event, tooltipHtml(Number(hit.dataset.histMonth)));
  });
  root.addEventListener("mouseleave", () => tip?.hideTT?.());
}

function renderChrome() {
  const year = selectedYear ?? 2026;
  const areaEl = document.getElementById("silt-hist-areas");
  if (areaEl) {
    areaEl.innerHTML =
      `<span class="silt-areas-label">Areas</span>` +
      AREA_IDS.map((id) => {
        const a = areas.get(id);
        const cls = `silt-area-btn${id === activeArea ? " active" : ""}${a ? " is-set" : ""}`;
        const title = a ? `Area ${id}${a.loading ? " · loading" : ""}` : `Draw Area ${id}: click 4 points on the river`;
        return `<button type="button" class="${cls}" data-silt-area="${id}" title="${title}">${id}${a ? "" : " +"}</button>`;
      }).join("");
  }
  const years = document.getElementById("silt-hist-years");
  if (years) {
    years.innerHTML = YEARS.map((y) =>
      `<button type="button" class="silt-year-btn${y === year ? " active" : ""}" data-year="${y}">${y}</button>`
    ).join("");
  }
  const months = document.getElementById("silt-hist-months");
  if (months) {
    const sl = slots();
    months.innerHTML = MONTH_SHORT.map((name, i) => {
      const rec = sl[i];
      const on = i + 1 === focusMonth ? " active" : "";
      return `<button type="button" class="silt-month-btn${on}" data-month="${i + 1}">${name}</button>`;
    }).join("");
  }
}

function showStatus(text) {
  const el = document.getElementById("silt-hist-status");
  if (el) el.innerHTML = text;
}

function completenessHtml() {
  const a = current();
  const done = new Map([...areas].filter(([, v]) => v.series).map(([k, v]) => [k, v.series]));
  if (!a?.series) return a?.loading ? `Area ${activeArea}: reading 2021–2026 monthly rasters…` : "";
  const one = validateSiltSeries(new Map([[activeArea, a.series]]));
  const all = validateSiltSeries(done);
  const sum = (v) => `${v.valid}/${v.expected} months`;
  return `<b>Area ${activeArea}</b> ${sum(one)}` +
    (done.size > 1 ? ` &nbsp;|&nbsp; <b>${done.size} areas</b> ${sum(all)}${all.complete ? " ✓" : ""}` : "");
}

function axisMax(values) {
  let max = 0;
  for (const value of values) if (fin(value) && value > max) max = value;
  if (max <= 0) return 1;
  const step = Math.pow(10, Math.floor(Math.log10(max)));
  return Math.ceil((max * 1.08) / step) * step;
}

/** Shorter axis title for short charts (same quantity and unit). */
function shortYLabel(label) {
  if (/volume/i.test(label)) return "Volume (m³)";
  if (/area/i.test(label)) return "Area (%)";
  return label;
}

/** Host size in CSS px; the chart is drawn 1:1 so it fills its panel and labels stay at their CSS size. */
function chartBox(host) {
  const w = Math.round(host?.clientWidth || 0);
  const h = Math.round(host?.clientHeight || 0);
  return w >= 160 && h >= 80 ? { w, h } : { w: 420, h: 150 };
}

function chartSvg(yLabel, ticks, body, aria, host) {
  const { w, h } = chartBox(host);
  const left = 64; // room for the rotated axis title + tick numbers without overlap
  const right = 8;
  const top = 12;
  const bottom = 30;
  const plotW = w - left - right;
  const plotH = h - top - bottom;
  const lines = ticks.map((tick) => {
    const y = top + plotH - (tick.t * plotH);
    return `<line x1="${left}" y1="${y.toFixed(1)}" x2="${w - right}" y2="${y.toFixed(1)}" class="silt-hist-gridline"/>` +
      `<text x="${left - 6}" y="${(y + 3).toFixed(1)}" class="silt-hist-tick" text-anchor="end">${tick.label}</text>`;
  }).join("");
  const labels = MONTH_SHORT.map((name, i) => {
    const x = left + ((i + 0.5) * plotW) / 12;
    return `<text x="${x.toFixed(1)}" y="${h - 16}" class="silt-hist-tick" text-anchor="middle">${name}</text>`;
  }).join("");
  const hits = MONTH_SHORT.map((_, i) => {
    const x = left + (i * plotW) / 12;
    return `<rect x="${x.toFixed(1)}" y="${top}" width="${(plotW / 12).toFixed(1)}" height="${plotH}" class="silt-hist-hit" data-hist-month="${i}"/>`;
  }).join("");
  return `<svg class="silt-hist-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${aria}">` +
    `<text x="12" y="${top + plotH / 2}" class="silt-hist-ylabel" text-anchor="middle" dominant-baseline="middle" transform="rotate(-90 12 ${top + plotH / 2})">${plotH < yLabel.length * 6.6 ? shortYLabel(yLabel) : yLabel}</text>` +
    lines + body(left, top, plotW, plotH) + labels +
    `<text x="${(left + plotW / 2).toFixed(1)}" y="${h - 3}" class="silt-hist-axis" text-anchor="middle">Month</text>` +
    hits + `</svg>`;
}

function volumeBody(left, top, plotW, plotH) {
  const sl = slots();
  const max = axisMax(sl.map((r) => r?.volumeM3));
  const y = (v) => top + plotH - Math.max(0, Math.min(1, v / max)) * plotH;
  let peakI = -1;
  sl.forEach((rec, i) => {
    if (rec && fin(rec.volumeM3) && (peakI < 0 || rec.volumeM3 > sl[peakI].volumeM3)) peakI = i;
  });
  const peakMark = peakI >= 0
    ? `<text x="${(left + (peakI + 0.5) * (plotW / 12)).toFixed(1)}" y="${Math.max(top + 8, y(sl[peakI].volumeM3) - 4).toFixed(1)}" class="silt-hist-peak" text-anchor="middle">▲ Peak</text>`
    : "";
  return peakMark + sl.map((rec, i) => {
    if (!rec || !fin(rec.volumeM3)) return "";
    const colW = plotW / 12;
    const x = left + i * colW;
    const color = BAR_COLOR;
    const sel = rec.month === focusMonth ? " is-selected" : "";
    const top0 = y(rec.volumeM3);
    const bar = `<rect class="silt-hist-bar${sel}" x="${(x + colW * 0.18).toFixed(1)}" y="${top0.toFixed(1)}" width="${(colW * 0.64).toFixed(1)}" height="${Math.max(1, top + plotH - top0).toFixed(1)}" style="fill:${color}"/>`;
    return bar;
  }).join("");
}

function classBody(left, top, plotW, plotH) {
  return slots().map((rec, i) => {
    if (!rec?.classes?.length) return "";
    const colW = plotW / 12;
    const x = left + i * colW;
    let y = top + plotH;
    const bars = rec.classes.map((item, classIndex) => {
      const h = ((item.pct || 0) / 100) * plotH;
      y -= h;
      if (h <= 0) return "";
      return `<rect x="${(x + colW * 0.18).toFixed(1)}" y="${y.toFixed(1)}" width="${(colW * 0.64).toFixed(1)}" height="${Math.max(h, 0.5).toFixed(1)}" fill="${CLASS_COLORS[classIndex]}"/>`;
    }).join("");
    const mark = rec.month === focusMonth
      ? `<rect class="silt-hist-select" x="${(x + colW * 0.18).toFixed(1)}" y="${top}" width="${(colW * 0.64).toFixed(1)}" height="${plotH}"/>`
      : "";
    return bars + mark;
  }).join("");
}

function previousRecord(rec) {
  if (!rec) return null;
  return rec.month > 1 ? recordAt(rec.year, rec.month - 1) : recordAt(rec.year - 1, 12);
}

function tooltipHtml(monthIndex) {
  const rec = slots()[monthIndex];
  const when = `${MONTH_FULL[monthIndex]} ${selectedYear}`;
  const row = (k, v) => `<div class="silt-tt-row"><span>${k}</span><b>${v}</b></div>`;
  if (!rec) return row("Month", when) + row("Silt volume", "Loading…");
  const prev = previousRecord(rec);
  const diff = prev && fin(prev.volumeM3) ? rec.volumeM3 - prev.volumeM3 : null;
  return row("Area · month", `${activeArea} · ${when}`) +
    row("Silt volume", fmtM3(rec.volumeM3)) +
    row("Avg thickness", fmtM(rec.thicknessM)) +
    row("Low / Moderate", `${fmtPct(rec.classes[0]?.pct)} / ${fmtPct(rec.classes[1]?.pct)}`) +
    row("High / Very High", `${fmtPct(rec.classes[2]?.pct)} / ${fmtPct(rec.classes[3]?.pct)}`) +
    row("Change vs previous month", diff == null ? "N/A" : fmtSigned(diff, 0, " m³"));
}

function volumeTicks(max) {
  return [0, 0.25, 0.5, 0.75, 1].map((t) => ({ t, label: Math.round(max * t).toLocaleString("en-IN") }));
}
function percentTicks() {
  return [0, 25, 50, 75, 100].map((n) => ({ t: n / 100, label: String(n) }));
}

function chooseArea(id) {
  if (!AREA_IDS.includes(id)) return;
  activeArea = id;
  const a = areas.get(id);
  const scene = window.__MM_SCENE__;
  if (a) {
    // Re-draw that area's polygon (its series is already cached by key).
    scene?.loadSiltAnalysisPoints?.(a.points);
    paint();
  } else {
    // Empty slot: start a fresh 4-point selection for this area.
    scene?.resetSiltAnalysis?.();
    renderChrome();
    clearCharts();
    showStatus(`Area ${id}: click 4 points on the river to draw it.`);
  }
}

function chooseYear(year) {
  selectedYear = year;
  paint(); // every month of the new year is refreshed
}

function chooseMonth(month) {
  if (month < 1 || month > 12) return;
  focusMonth = month;
  paint();
}

function stepMonth(dir) {
  let y = selectedYear ?? 2026;
  let m = focusMonth + (dir > 0 ? 1 : -1);
  if (m > 12) { m = 1; y += 1; }
  if (m < 1) { m = 12; y -= 1; }
  if (!YEARS.includes(y)) return false;
  selectedYear = y;
  focusMonth = m;
  paint();
  return true;
}

let playing = false;
let playTimer = 0;
function pausePlayback() {
  playing = false;
  clearTimeout(playTimer);
  document.querySelector("[data-silt-play='play']")?.classList.remove("is-on");
}
function startPlayback() {
  pausePlayback();
  playing = true;
  document.querySelector("[data-silt-play='play']")?.classList.add("is-on");
  const speed = () => Number(document.getElementById("silt-play-speed")?.value) || 900;
  const tick = () => {
    if (!playing) return;
    if (!stepMonth(1)) { pausePlayback(); return; }
    playTimer = setTimeout(tick, speed());
  };
  playTimer = setTimeout(tick, speed());
}

/** 3D surface: the month's own raster, or the nearest observed raster scaled to its thickness. */
function sync3d() {
  const rec = selectedRecord();
  if (!rec) return;
  const scene = window.__MM_SCENE__;
  if (rec.status === SILT_STATUS.OBSERVED) scene?.setSiltAnalysisPeriod?.(rec.id, { scale: 1 });
  else if (rec.sourceId) scene?.setSiltAnalysisPeriod?.(rec.sourceId, { scale: rec.scale3d });
}

function summaryHtml() {
  const rec = selectedRecord();
  const area = rec?.areaM2;
  const ha = fin(area) ? (area / 10000).toFixed(2) + " ha" : "N/A";
  const when = `${MONTH_FULL[focusMonth - 1]} ${selectedYear ?? ""}`.trim();
  const card = (icon, label, value, sub = "") =>
    `<div class="silt-kpi"><i class="silt-kpi__ico" aria-hidden="true">${icon}</i>` +
    `<div><span>${label}</span><b>${value}</b>${sub ? `<em>${sub}</em>` : ""}</div></div>`;
  return card(KPI_ICONS.area, `Selected Area · ${activeArea}`, fmtM2(area), ha) +
    card(KPI_ICONS.volume, "Silt Volume", rec ? fmtM3(rec.volumeM3) : "N/A") +
    card(KPI_ICONS.thickness, "Average Thickness", rec ? fmtM(rec.thicknessM) : "N/A") +
    card(KPI_ICONS.period, "Selected Period", when);
}

function compareHtml() {
  const cur = selectedRecord();
  if (!cur) return "";
  const prev = previousRecord(cur);
  const card = (lbl, value, kind) => `<div class="silt-compare-card is-${kind}"><span>${lbl}</span><b>${value}</b></div>`;
  const vol = prev ? cur.volumeM3 - prev.volumeM3 : null;
  const volPct = prev && prev.volumeM3 > 0 ? (vol / prev.volumeM3) * 100 : null;
  const th = prev ? cur.thicknessM - prev.thicknessM : null;
  const classCards = [0, 1, 2, 3].map((i) => {
    const d = prev ? cur.classes[i].pct - prev.classes[i].pct : null;
    // A growing Low share is beneficial (green); growing Moderate/High/Very High is adverse (orange).
    const kind = deltaKind(d);
    const shown = i === 0 && kind !== "flat" ? (kind === "up" ? "down" : "up") : kind;
    return card(`${cur.classes[i].label} share change`, d == null ? "N/A" : `${arrow(d)} ${fmtSigned(d, 1, " pp")}`, shown);
  }).join("");
  const prevName = prev ? `${MONTH_FULL[prev.month - 1]} ${prev.year}` : "N/A";
  return `<p class="silt-compare-note">Compared with ${prevName}.</p>` +
    card("Previous volume", fmtM3(prev?.volumeM3), "flat") +
    card("Selected volume", fmtM3(cur.volumeM3), "flat") +
    card("Volume change", vol == null ? "N/A" : `${arrow(vol)} ${fmtSigned(vol, 0, " m³")}`, deltaKind(vol)) +
    card("Volume change %", volPct == null ? "N/A" : `${arrow(volPct)} ${fmtSigned(volPct, 1, "%")}`, deltaKind(volPct)) +
    card("Thickness change", th == null ? "N/A" : `${arrow(th)} ${fmtSigned(th, 3, " m")}`, deltaKind(th)) +
    classCards;
}

/** Loader inside the empty chart panels while an area's monthly rasters are read. */
function showChartLoader(done, total, text) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  const html = `<div class="silt-chart-loader" role="status" aria-live="polite">
      <span class="silt-chart-spinner" aria-hidden="true"></span>
      <div class="silt-chart-loader-text">${text}… <b>${done} / ${total}</b></div>
      <div class="silt-chart-loader-bar"><i style="width:${pct}%"></i></div>
    </div>`;
  for (const elId of ["silt-month-volume", "silt-month-class"]) {
    const el = document.getElementById(elId);
    if (el) el.innerHTML = html;
  }
  showStatus(`Area ${activeArea}: ${text.toLowerCase()} · ${pct}%`);
}

function clearCharts() {
  for (const id of ["silt-month-volume", "silt-month-class", "silt-summary", "silt-compare"]) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = "";
  }
}

function paint() {
  renderChrome();
  showStatus(completenessHtml());
  const s = series();
  if (!s) {
    clearCharts();
    return;
  }
  const summary = document.getElementById("silt-summary");
  const compare = document.getElementById("silt-compare");
  if (summary) summary.innerHTML = summaryHtml();
  if (compare) compare.innerHTML = compareHtml();
  drawMonthlyCharts();
  sync3d();
}

function drawMonthlyCharts() {
  const volume = document.getElementById("silt-month-volume");
  const klass = document.getElementById("silt-month-class");
  if (!series()) return;
  if (volume) {
    const max = axisMax(slots().map((r) => r?.volumeM3));
    volume.innerHTML = chartSvg("Silt Volume Index (m³)", volumeTicks(max), volumeBody, "Monthly silt volume", volume);
  }
  if (klass) klass.innerHTML = chartSvg("Classified Area (%)", percentTicks(), classBody, "Monthly silt classification", klass);
  watchChartSize(volume);
  watchChartSize(klass);
}

// Redraw at the new pixel size when a chart panel is resized (window, dashboard, maximize).
const chartSizes = new WeakMap();
let chartRedrawQueued = false;
const chartResize = typeof ResizeObserver === "function"
  ? new ResizeObserver((entries) => {
    let changed = false;
    for (const e of entries) {
      const { w, h } = chartBox(e.target);
      const prev = chartSizes.get(e.target);
      if (w === 420 && h === 150 && !(e.target.clientWidth >= 160)) continue; // hidden / collapsed: keep last drawing
      if (!prev || Math.abs(prev.w - w) > 2 || Math.abs(prev.h - h) > 2) { chartSizes.set(e.target, { w, h }); changed = true; }
    }
    if (changed && !chartRedrawQueued) {
      chartRedrawQueued = true;
      requestAnimationFrame(() => {
        chartRedrawQueued = false;
        if (document.querySelector("#silt-month-volume .silt-hist-svg, #silt-month-class .silt-hist-svg")) drawMonthlyCharts();
      });
    }
  })
  : null;
function watchChartSize(el) {
  if (!el || !chartResize || el.dataset.siltSized) return;
  el.dataset.siltSized = "1";
  chartSizes.set(el, chartBox(el));
  chartResize.observe(el);
}

async function loadArea(id, entry) {
  const token = (entry.token = ++loadToken);
  entry.loading = true;
  entry.series = null;
  renderChrome();
  showStatus(completenessHtml());
  const total = SILT_CLASS_PERIODS.length;
  const showProgress = (done, text) => {
    if (id === activeArea && entry.token === token) showChartLoader(done, total, text);
  };
  showProgress(0, "Reading monthly silt rasters");
  // Four months at a time: raster downloads overlap instead of queuing one by one.
  const rows = new Array(total);
  let done = 0;
  let next = 0;
  const worker = async () => {
    while (next < total) {
      const i = next++;
      if (entry.token !== token) return;
      rows[i] = [SILT_CLASS_PERIODS[i].id, await summarizeSiltPolygon(entry.points, SILT_CLASS_PERIODS[i].id)];
      done++;
      showProgress(done, "Reading monthly silt rasters");
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (entry.token !== token) return;
  showProgress(total, "Completing Jan–Dec for 2021–2026");
  const s = await buildSiltMonthlySeries({
    points: entry.points,
    byId: new Map(rows),
    summarize: (pts, periodId) => summarizeSiltPolygon(pts, periodId),
  });
  if (entry.token !== token) return;
  entry.series = s;
  entry.loading = false;
  if (selectedYear == null) selectedYear = 2026;
  if (id === activeArea) paint();
  else renderChrome();
}

/**
 * Called by the silt panel whenever the drawn 4-point area is analysed.
 * The polygon is stored in the active area slot (A–D) and gets its own monthly series.
 * @param {{x:number,z:number}[]} points
 */
export function updateHistoricalSilt(points, _edge, tooltip, periodId) {
  tip = tooltip;
  ensureBound();
  if (selectedYear == null && typeof periodId === "string" && periodId.length >= 7) {
    const month = Number(periodId.slice(5, 7));
    const year = Number(periodId.slice(0, 4));
    if (month >= 1 && month <= 12) focusMonth = month;
    if (year >= YEARS[0] && year <= YEARS.at(-1)) selectedYear = year;
  }
  if (!points || points.length < 3) {
    renderChrome();
    if (!areas.size) showStatus("Select four points to read historical silt (Area A).");
    return;
  }
  const pts = points.map((p) => ({ x: Number(p.x), z: Number(p.z) }));
  const key = pts.map((p) => `${p.x.toFixed(1)},${p.z.toFixed(1)}`).join("|");
  // Same polygon as an existing area → just switch to it.
  for (const [id, a] of areas) {
    if (a.key === key) {
      activeArea = id;
      if (a.series) paint();
      else renderChrome();
      return;
    }
  }
  const entry = { points: pts, key, series: null, loading: true, token: 0 };
  areas.set(activeArea, entry);
  void loadArea(activeArea, entry).catch((err) => {
    console.warn("[silt-history]", err);
    entry.loading = false;
    entry.error = String(err?.message || err);
    showStatus(`Area ${activeArea}: historical rasters could not be read.`);
  });
}

/** Test / console hook: completeness of every drawn area. */
window.__MM_SILT_SERIES__ = {
  areas,
  validate: () => validateSiltSeries(new Map([...areas].filter(([, a]) => a.series).map(([k, a]) => [k, a.series]))),
};
