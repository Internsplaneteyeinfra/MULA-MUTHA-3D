/**
 * Boot stages shown on the title-card loader ("Preparing your 3D river scene").
 *
 * Each row is a real step of the GIS boot. A stage starts when that work starts and reaches
 * 100 % only when it has actually finished. While it runs, its bar eases towards 90 % over the
 * stage's typical duration (we cannot measure byte-level progress for these steps).
 *
 * Emits `rivereye-gis-stages` (detail: stage list) on window; the latest list is also kept on
 * window.__RIVEREYE_GIS_STAGES__ so a loader mounted later starts from the current state.
 */

const STAGES = [
  { id: "depth", label: "Water-depth grid", typicalS: 1.1 },
  { id: "river", label: "River corridor · 10 m chainage", typicalS: 1.3 },
  { id: "terrain", label: "Terrain (FABDEM DTM)", typicalS: 2.2 },
  { id: "bridges", label: "Bridges", typicalS: 1.4 },
  { id: "scene", label: "3D river scene", typicalS: 1.5 },
  { id: "urban", label: "Buildings, roads & trees", typicalS: 2.4 },
  { id: "hydro", label: "Live hydrology · NadiTwin", typicalS: 2 },
  { id: "weather", label: "Live weather", typicalS: 1.5 },
  { id: "bodcod", label: "Live BOD / COD · JalNetra", typicalS: 12 },
];

const stages = new Map(
  STAGES.map((s, order) => [s.id, { ...s, order, pct: 0, status: "pending", startedAt: 0, note: "" }]),
);
let raf = 0;
let lastEmit = 0;

function snapshot() {
  return [...stages.values()]
    .filter((s) => s.status !== "pending")
    .sort((a, b) => a.order - b.order)
    .map(({ id, label, pct, status, note }) => ({ id, label, pct: Math.round(pct), status, note }));
}

function emit(force = false) {
  const now = performance.now();
  if (!force && now - lastEmit < 90) return;
  lastEmit = now;
  const list = snapshot();
  window.__RIVEREYE_GIS_STAGES__ = list;
  window.dispatchEvent(new CustomEvent("rivereye-gis-stages", { detail: list }));
}

function tick() {
  raf = 0;
  const now = performance.now();
  let active = false;
  for (const s of stages.values()) {
    if (s.status !== "active") continue;
    active = true;
    const t = (now - s.startedAt) / 1000;
    s.pct = Math.max(s.pct, 90 * (1 - Math.exp(-t / Math.max(0.5, s.typicalS))));
  }
  emit();
  if (active) raf = requestAnimationFrame(tick);
}

export function stageStart(id) {
  const s = stages.get(id);
  if (!s || s.status !== "pending") return;
  s.status = "active";
  s.startedAt = performance.now();
  emit(true);
  if (!raf) raf = requestAnimationFrame(tick);
}

export function stageDone(id, note = "") {
  const s = stages.get(id);
  if (!s || s.status === "done") return;
  s.status = "done";
  s.pct = 100;
  s.note = note;
  emit(true);
}

/** Route the boot loader's progress messages (geo/load.js, main.js) to stages. */
export function stageFromMessage(msg = "") {
  const m = String(msg);
  if (/water-depth|excel water/i.test(m) && !/corridor/i.test(m)) stageStart("depth");
  else if (/chainage kml|river corridor/i.test(m)) {
    stageDone("depth");
    stageStart("river");
  } else if (/terrain|dtm|fabdem/i.test(m)) {
    stageDone("depth");
    stageDone("river");
    stageStart("terrain");
  } else if (/bridges/i.test(m)) {
    stageDone("terrain");
    stageStart("bridges");
  } else if (/building geographic scene/i.test(m)) {
    stageDone("depth");
    stageDone("river");
    stageDone("terrain");
    stageStart("scene");
  }
}
