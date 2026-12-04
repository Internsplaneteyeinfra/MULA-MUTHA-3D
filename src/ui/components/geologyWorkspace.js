import {
  Mountain,
  Activity,
  LandPlot,
  GitBranch,
  Sun,
  Waves,
} from "lucide";
import { lucideHtml } from "../icons.js";
import { state } from "../../state.js";
import { mountFocusThemeHud } from "../mapFocus.js";
import {
  fetchStreamsBodCod,
  peekStreamsBodCod,
  streamBodCodForRecord,
  streamForDrainage,
} from "../../services/streamsBodCodService.js";
import { formatMgL } from "../../services/bodCodService.js";
import { unitFor } from "../../geo/layerUnits.js";

/** Reference lithology classes — exact percentages; colors match geology overlay raster. */
export const LITHOLOGY_CLASSES = [
  {
    id: "water",
    label: "Water",
    pct: "1.9%",
    unit: unitFor("spectral_lithology") || "class · %",
    color: "#01FFFF",
    samples: [
      [1, 255, 255],
      [1, 248, 248],
      [0, 240, 240],
    ],
  },
  {
    id: "basaltic",
    label: "Basaltic / Mafic",
    pct: "16.4%",
    color: "#880001",
    samples: [
      [139, 1, 1],
      [136, 0, 0],
      [128, 0, 0],
    ],
  },
  {
    id: "weathered",
    label: "Weathered Rock",
    pct: "11.7%",
    color: "#FF8C01",
    samples: [
      [255, 140, 1],
      [248, 136, 0],
      [232, 112, 0],
    ],
  },
  {
    id: "alluvial",
    label: "Alluvial / Sedimentary",
    pct: "8.2%",
    color: "#FFD700",
    samples: [
      [255, 215, 1],
      [248, 208, 0],
      [232, 200, 16],
    ],
  },
  {
    id: "ferruginous",
    label: "Ferruginous / Iron-rich",
    pct: "10.3%",
    color: "#FF0001",
    samples: [
      [255, 1, 1],
      [248, 0, 0],
      [232, 0, 0],
    ],
  },
  {
    id: "clay",
    label: "Clay-rich",
    pct: "14.3%",
    color: "#9370DB",
    samples: [
      [147, 112, 219],
      [144, 112, 216],
      [136, 112, 200],
    ],
  },
  {
    id: "silica",
    label: "Silica-rich",
    pct: "34.1%",
    color: "#708090",
    samples: [
      [112, 128, 144],
      [113, 128, 146],
      [120, 120, 160],
    ],
  },
  {
    id: "mixed",
    label: "Mixed Rock-soil",
    pct: "3.0%",
    color: "#92400E",
    samples: [
      [146, 64, 14],
      [184, 56, 0],
      [1, 102, 204],
      [1, 64, 140],
      [120, 48, 16],
    ],
  },
];

export const GEOLOGY_MODULES = [
  { id: "vehicle", label: "Vehicle", icon: Mountain, color: "#F97316", available: false },
  {
    id: "spectral_lithology",
    label: "Spectral Lithology",
    icon: Activity,
    color: "#38BDF8",
    available: true,
    unit: unitFor("spectral_lithology") || "class · %",
  },
  {
    id: "bank_erosion",
    label: "Erosion",
    icon: LandPlot,
    color: "#F08070",
    available: true,
    unit: unitFor("bank_erosion") || "class · %",
  },
  { id: "joining_streams", label: "Joining Streams", icon: GitBranch, color: "#4ADE80", available: true },
  {
    id: "main_stem",
    label: "Main Stem",
    icon: Sun,
    color: "#FACC15",
    available: true,
    unit: unitFor("channel_width") || "m",
  },
  {
    id: "bathymetry",
    label: "Bathymetry",
    icon: Waves,
    color: "#7DD3FC",
    available: true,
    dashboard: true,
    unit: unitFor("bathymetry") || "m",
  },
];

/**
 * Icon-only geology HUD toolbar (reference order).
 * tip = hover/aria label only — never shown as permanent text.
 * moduleId = existing activateModule() target.
 */
const GEOLOGY_TOOLBAR = [
  {
    moduleId: "spectral_lithology",
    tip: `Spectral Lithology (${unitFor("spectral_lithology") || "class · %"})`,
    icon: Activity,
    color: "#38BDF8",
  },
  {
    moduleId: "bank_erosion",
    tip: `Erosion (${unitFor("bank_erosion") || "class · %"})`,
    icon: LandPlot,
    color: "#F08070",
  },
  { moduleId: "joining_streams", tip: "Joining Streams", icon: GitBranch, color: "#4ADE80" },
  {
    moduleId: "main_stem",
    tip: `Main Stem (width ${unitFor("channel_width") || "m"} · chainage ${unitFor("chainage") || "m"})`,
    icon: Sun,
    color: "#FACC15",
  },
  {
    moduleId: "bathymetry",
    tip: `Bathymetry (${unitFor("bathymetry") || "m"})`,
    icon: Waves,
    color: "#7DD3FC",
  },
];

/** Exact class scale from bank erosion hotspot product (2016–2026, smoothed). Coverage %. */
export const BANK_EROSION_CLASSES = [
  { id: "none", label: "No erosion", color: "#90EE90", pct: "83.1%", unit: "class · %" },
  { id: "low", label: "Low erosion", color: "#FFFF00", pct: "15.5%", unit: "class · %" },
  { id: "moderate", label: "Moderate erosion", color: "#FFA500", pct: "1.4%", unit: "class · %" },
  { id: "high", label: "High erosion", color: "#FF0000", pct: "0%", unit: "class · %" },
  { id: "very_high", label: "Very high erosion", color: "#8B0000", pct: "0%", unit: "class · %" },
];

/** Depth ramp of RIverDepth_mulamutha.kml (shallow → deep · 0.25–2.6 m). */
export const BATHYMETRY_CLASSES = [
  { id: "0.25-0.72", label: "0.25–0.72 m", color: "#48C0F3", unit: "m" },
  { id: "0.72-1.19", label: "0.72–1.19 m", color: "#0083D4", unit: "m" },
  { id: "1.19-1.66", label: "1.19–1.66 m", color: "#006CB4", unit: "m" },
  { id: "1.66-2.13", label: "1.66–2.13 m", color: "#005085", unit: "m" },
  { id: "2.13-2.60", label: "2.13–2.60 m", color: "#001F3E", unit: "m" },
];

/**
 * Geology workspace — fixed header + module row;
 * Spectral Lithology / Bank Erosion legends dock in the left UI stack.
 * Active modules enter map-focus chrome (top chips + Back), same as Land Use.
 */
export function mountGeologyWorkspace(root) {
  const wrap = document.createElement("div");
  wrap.className = "geology-workspace";
  wrap.id = "geology-workspace";
  wrap.hidden = true;
  wrap.setAttribute("aria-label", "Geology workspace");

  const focusTheme = mountFocusThemeHud(root, {
    onBack() {
      // Focus chrome already closed — clear active module layers, keep toolbar open
      activateGen += 1;
      clearModuleLayers();
      hideAllPanels();
      setModuleActive(null, null);
    },
  });

  wrap.innerHTML = `
    <section class="geology-module-row" aria-label="Geology tools">
      <div class="geology-modules" role="toolbar" aria-label="Geology modules">
        ${GEOLOGY_TOOLBAR.map(
          (m) => `
          <button type="button" class="geology-module-btn"
            data-geo-module="${m.moduleId}"
            data-geo-key="${m.key || m.moduleId}"
            data-tip="${m.tip}"
            aria-label="${m.tip}"
            title="${m.tip}"
            aria-pressed="false"
            style="--geo-accent:${m.color}">
            <span class="geology-module-icon" style="color:${m.color}" aria-hidden="true">${lucideHtml(m.icon, { size: 26, strokeWidth: 1.75, className: "geo-mod-svg" })}</span>
            <span class="geology-module-dot" aria-hidden="true"></span>
          </button>`,
        ).join("")}
      </div>
    </section>

    <div class="geology-content" id="geology-content" aria-live="polite">
      <section class="geology-panel geology-panel--vehicle" data-geo-panel="vehicle" hidden></section>

      <section class="geology-panel geology-panel--lithology" data-geo-panel="spectral_lithology" hidden>
        <aside class="spectral-lithology-legend geo-field-note" aria-label="Spectral lithology scale">
          <header class="geo-field-note__head">
            <strong>Spectral lithology</strong>
            <small>class · %</small>
            <span class="spectral-lithology-legend__dot" aria-hidden="true"></span>
          </header>
          <ul class="spectral-lithology-legend__list">
            ${LITHOLOGY_CLASSES.map(
              (c) => `
              <li class="spectral-lithology-legend__row" title="${c.label}">
                <span class="spectral-lithology-legend__swatch" style="background:${c.color}"></span>
                <strong class="spectral-lithology-legend__pct">${c.pct}</strong>
                <span class="spectral-lithology-legend__label">${c.label}</span>
              </li>`,
            ).join("")}
          </ul>
        </aside>
      </section>

      <section class="geology-panel geology-panel--erosion" data-geo-panel="bank_erosion" hidden>
        <aside class="bank-erosion-legend geo-field-note" aria-label="Erosion hotspots legend">
          <header class="geo-field-note__head">
            <strong>Erosion</strong>
            <small>class · % · 2016–2026</small>
          </header>
          <ul class="bank-erosion-legend__list">
            ${BANK_EROSION_CLASSES.map(
              (c) => `
              <li class="bank-erosion-legend__row" title="${c.label}">
                <span class="bank-erosion-legend__swatch" style="background:${c.color}"></span>
                <strong class="bank-erosion-legend__pct">${c.pct}</strong>
                <span class="bank-erosion-legend__label">${c.label}</span>
              </li>`,
            ).join("")}
          </ul>
        </aside>
      </section>
      <section class="geology-panel geology-panel--joining" data-geo-panel="joining_streams" hidden>
        <aside class="joining-streams-panel geo-field-note" aria-label="Joining streams">
          <header class="geo-field-note__head">
            <strong>JOINING STREAMS</strong>
            <small>Drainage → river</small>
          </header>
          <div class="joining-streams-panel__title" id="joining-stream-title">Nearest drainage</div>
          <div class="joining-streams-panel__kv" id="joining-stream-kv">
            <div class="js-kv"><span class="js-k">Status</span><span class="js-v">Select a channel</span></div>
          </div>
          <div class="joining-streams-panel__nav" id="joining-stream-panel-nav" hidden>
            <button type="button" class="joining-streams-panel__nav-btn" id="js-panel-prev" aria-label="Previous drainage">‹</button>
            <span class="joining-streams-panel__nav-count" id="js-panel-count">0 / 0</span>
            <button type="button" class="joining-streams-panel__nav-btn" id="js-panel-next" aria-label="Next drainage">›</button>
          </div>
        </aside>
      </section>
      <section class="geology-panel geology-panel--main-stem" data-geo-panel="main_stem" hidden>
        <aside class="main-stem-panel geo-field-note geo-field-note--stem" aria-label="Main stem">
          <header class="geo-field-note__head">
            <strong>Main stem</strong>
            <small>Mula–Mutha centerline</small>
          </header>
          <p class="geo-field-note__hint">Gold line follows the river’s surveyed course.</p>
        </aside>
      </section>

      <section class="geology-panel geology-panel--bathymetry" data-geo-panel="bathymetry" hidden>
        <aside class="bathymetry-legend geo-field-note geo-field-note--bathy" aria-label="Bathymetry depth classes">
          <header class="geo-field-note__head">
            <strong>Bathymetry</strong>
            <small>m · depth classes · Mandovi RiverEye units</small>
          </header>
          <div class="bathy-sounding" role="img" aria-label="Depth scale from 0.25 to 2.60 metres">
            <div class="bathy-sounding__bar" aria-hidden="true"></div>
            <div class="bathy-sounding__ticks">
              ${BATHYMETRY_CLASSES.map((c) => `<span>${c.label.replace(" m", "")}</span>`).join("")}
            </div>
            <div class="bathy-sounding__ends">
              <span>Shallower</span>
              <span>Deeper</span>
            </div>
          </div>
          <p class="geo-field-note__hint">Click anywhere on the blue river to read its water depth.</p>
        </aside>
      </section>
    </div>
  `;

  root.appendChild(wrap);

  let leftStack = document.getElementById("left-ui-stack");
  if (!leftStack) {
    leftStack = document.createElement("div");
    leftStack.id = "left-ui-stack";
    leftStack.className = "left-ui-stack";
    root.appendChild(leftStack);
  }
  const erosionPanel = wrap.querySelector(".geology-panel--erosion");
  const lithologyPanel = wrap.querySelector(".geology-panel--lithology");
  const joiningPanel = wrap.querySelector(".geology-panel--joining");
  const mainStemPanel = wrap.querySelector(".geology-panel--main-stem");
  const bathymetryPanel = wrap.querySelector(".geology-panel--bathymetry");
  function dockPanel(panel) {
    if (!panel) return;
    const river = leftStack.querySelector("#river-data-panel");
    if (river) leftStack.insertBefore(panel, river.nextSibling);
    else leftStack.appendChild(panel);
  }
  // Stack: River Data → analysis panels (all start hidden; open only via toolbar)
  dockPanel(erosionPanel);
  dockPanel(lithologyPanel);
  dockPanel(joiningPanel);
  dockPanel(mainStemPanel);
  dockPanel(bathymetryPanel);
  for (const panel of [erosionPanel, lithologyPanel, joiningPanel, mainStemPanel, bathymetryPanel]) {
    if (!panel) continue;
    panel.hidden = true;
    panel.classList.remove("is-visible", "is-leaving");
  }

  const joiningKv = wrap.querySelector("#joining-stream-kv") || joiningPanel?.querySelector("#joining-stream-kv");
  const joiningTitle = joiningPanel?.querySelector("#joining-stream-title") || document.getElementById("joining-stream-title");
  const joiningPanelNav = joiningPanel?.querySelector("#joining-stream-panel-nav") || document.getElementById("joining-stream-panel-nav");
  const joiningPanelCount = joiningPanel?.querySelector("#js-panel-count") || document.getElementById("js-panel-count");

  function waterwayTypeLabel(ww) {
    const s = String(ww || "").toLowerCase();
    if (s === "drain") return "Minor Drainage";
    if (s === "stream") return "Stream / Nullah";
    if (s === "canal") return "Canal";
    if (s === "ditch") return "Ditch";
    return ww ? String(ww) : "Minor Drainage";
  }

  function showJoiningCard(rec) {
    if (!joiningKv || !rec) return;
    const m = rec.meta || {};
    // Source name only — never invent "Unnamed …" or show D-IDs as a name
    const rawCandidates = [m.name, m.nameEn, m.intName, rec.displayName, rec.name];
    let name = "";
    for (const c of rawCandidates) {
      const s = String(c || "").trim();
      if (!s || /^unnamed\b/i.test(s)) continue;
      name = s;
      break;
    }
    if (joiningTitle) {
      joiningTitle.textContent = name;
      joiningTitle.hidden = !name;
      joiningTitle.style.display = name ? "" : "none";
    }

    const dist =
      rec.distanceToRiverM != null
        ? `${Math.round(Number(rec.distanceToRiverM) * 10) / 10} m`
        : rec.connection?.distanceToBank != null
          ? `${Math.round(Number(rec.connection.distanceToBank) * 10) / 10} m`
          : rec.connection?.distance != null
            ? `${Math.round(Number(rec.connection.distance) * 10) / 10} m`
            : "—";

    const lon =
      rec.outletLon != null && Number.isFinite(Number(rec.outletLon))
        ? Number(rec.outletLon).toFixed(6)
        : "—";
    const lat =
      rec.outletLat != null && Number.isFinite(Number(rec.outletLat))
        ? Number(rec.outletLat).toFixed(6)
        : "—";

    const rows = [
      ["Type", waterwayTypeLabel(m.waterway)],
      ["Nearest Chainage", rec.riverChainageLabel || rec.nearestChainageLabel || "—"],
      ["Distance", dist],
      ["Flow", "→ River"],
      ["Status", rec.connectsToRiver ? "Connected" : "Disconnected"],
      ["Lon / Lat", lon !== "—" ? `${lon}, ${lat}` : "—"],
    ];
    if (m.osmId) rows.push(["OSM", String(m.osmId)]);
    if (m.nameMr) rows.push(["Name (MR)", String(m.nameMr)]);

    joiningKv.innerHTML =
      rows
        .map(
          ([k, v]) =>
            `<div class="js-kv"><span class="js-k">${k}</span><span class="js-v">${v}</span></div>`,
        )
        .join("") +
      `<div class="js-bod" id="js-bod-rows"><div class="js-kv"><span class="js-k">BOD / COD</span><span class="js-v">Loading…</span></div></div>`;
    renderJoiningBod(rec);
    document.dispatchEvent(new CustomEvent("joining-stream-bod", { detail: { selected: rec } }));

    const total = window.__MM_SCENE__?.getJoiningStreamCount?.() ?? 0;
    const idx = rec.navigationNumber ?? (rec.navIndex ?? 0) + 1;
    if (joiningPanelNav) joiningPanelNav.hidden = total < 1;
    if (joiningPanelCount) joiningPanelCount.textContent = total ? `${idx} / ${total}` : "0 / 0";
  }

  /** JalNetra /api/streams-bod-cod values for this channel (live, else bundled fallback). */
  let joiningBodToken = 0;
  async function renderJoiningBod(rec) {
    const token = ++joiningBodToken;
    const rowsFor = (data) => {
      const s = streamForDrainage(rec, data);
      const v = streamBodCodForRecord(rec, data);
      if (!v) return null;
      const src = [
        v.nearestFill ? "nearest pixel" : "",
        data._source && data._source !== "live" ? data._source : "",
      ]
        .filter(Boolean)
        .join(" · ");
      return [
        ["BOD", formatMgL(v.bod)],
        ["COD", formatMgL(v.cod)],
        ["Class", String(v.cls || "—")],
        [
          "As of",
          `${v.date || data.generated || "—"} · ${v.streamId || s?.stream_id || "—"}${src ? ` · ${src}` : ""}`,
        ],
      ];
    };
    const paint = (body) => {
      const host = joiningKv?.querySelector("#js-bod-rows");
      if (token !== joiningBodToken || !host || !body) return;
      host.innerHTML = body
        .map(
          ([k, v]) =>
            `<div class="js-kv"><span class="js-k">${k}</span><span class="js-v">${escapeText(v)}</span></div>`,
        )
        .join("");
    };

    // Numbers already in memory (bundled/cached) show at once; live replaces them when it lands.
    const pending = fetchStreamsBodCod(); // also seeds the bundled payload synchronously
    const shown = peekStreamsBodCod();
    if (shown) paint(rowsFor(shown));
    try {
      const data = await pending;
      paint(rowsFor(data) || (shown ? null : [["BOD / COD", "No series for this channel"]]));
    } catch (err) {
      console.warn("[streams-bod-cod]", err);
      if (!shown) paint([["BOD / COD", "Data unavailable"]]);
    }
  }

  function escapeText(v) {
    return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }

  function clearJoiningCard() {
    joiningBodToken++;
    document.dispatchEvent(new CustomEvent("joining-stream-bod", { detail: { selected: null, hover: null } }));
    if (joiningTitle) {
      joiningTitle.textContent = "";
      joiningTitle.hidden = true;
      joiningTitle.style.display = "none";
    }
    if (joiningKv) {
      joiningKv.innerHTML =
        `<div class="js-kv"><span class="js-k">Status</span><span class="js-v">Select a channel</span></div>`;
    }
    if (joiningPanelNav) joiningPanelNav.hidden = true;
    if (joiningPanelCount) joiningPanelCount.textContent = "0 / 0";
  }

  joiningPanel?.querySelector("#js-panel-prev")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.__MM_SCENE__?.stepJoiningStream?.(-1);
  });
  joiningPanel?.querySelector("#js-panel-next")?.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    window.__MM_SCENE__?.stepJoiningStream?.(1);
  });

  window.__MM_JOINING_CARD__ = {
    show: showJoiningCard,
    clear: clearJoiningCard,
  };

  function geologyPanels() {
    const list = [...wrap.querySelectorAll(".geology-panel")];
    for (const panel of [lithologyPanel, erosionPanel, joiningPanel, mainStemPanel, bathymetryPanel]) {
      if (panel && !list.includes(panel)) list.push(panel);
    }
    // Docked panels live under #left-ui-stack — still hide them with the rest.
    document.querySelectorAll("#left-ui-stack > .geology-panel").forEach((panel) => {
      if (!list.includes(panel)) list.push(panel);
    });
    return list;
  }

  let activeModule = null;
  let activeModuleKey = null;
  let transitionTimer = 0;
  let activateGen = 0;

  function setModuleActive(id, key = null) {
    activeModule = id;
    activeModuleKey = key;
    wrap.querySelectorAll(".geology-module-btn").forEach((btn) => {
      const matchId = id != null && btn.dataset.geoModule === id;
      const matchKey = key != null ? btn.dataset.geoKey === key : true;
      const on = matchId && matchKey;
      btn.classList.toggle("is-active", on);
      btn.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }

  function hideAllPanels() {
    if (transitionTimer) {
      window.clearTimeout(transitionTimer);
      transitionTimer = 0;
    }
    geologyPanels().forEach((panel) => {
      panel.classList.remove("is-visible", "is-leaving");
      panel.hidden = true;
    });
  }

  function showPanel(id) {
    hideAllPanels();
    const next =
      id === "bank_erosion" && erosionPanel
        ? erosionPanel
        : id === "spectral_lithology" && lithologyPanel
          ? lithologyPanel
          : id === "joining_streams" && joiningPanel
            ? joiningPanel
            : id === "main_stem" && mainStemPanel
              ? mainStemPanel
              : id === "bathymetry" && bathymetryPanel
                ? bathymetryPanel
                : wrap.querySelector(`.geology-panel[data-geo-panel="${id}"]`);
    if (!next) return;
    next.hidden = false;
    void next.offsetWidth;
    next.classList.add("is-visible");
  }

  function clearModuleLayers(exceptId = null) {
    window.__MM_SCENE__?.hideHydrology?.();
    state.hydrologyHidesWater = false;
    state.hydrologyHidesFlood = false;
    state.bankErosionMode = false;
    state.bankErosionTipActive = false;
    state.lithologyMode = false;
    state.lithologyTipActive = false;
    state.joiningStreamsMode = false;
    state.joiningStreamsTipActive = false;
    state.mainStemMode = false;
    state.bathymetryMode = false;
    root.classList.remove(
      "bank-erosion-mode",
      "lithology-mode",
      "joining-streams-mode",
      "main-stem-mode",
      "bathymetry-mode",
    );
    window.__MM_SCENE__?.clearLithologyPick?.();
    window.__MM_SCENE__?.setJoiningStreams?.(false);
    window.__MM_SCENE__?.setMainStem?.(false);
    window.__MM_SCENE__?.setBathymetry?.(false);
    window.__MM_JOINING_CARD__?.clear?.();
  }

  function enterGeologyFocus(moduleId) {
    let classes = [];
    if (moduleId === "spectral_lithology") classes = LITHOLOGY_CLASSES;
    else if (moduleId === "bank_erosion") classes = BANK_EROSION_CLASSES;
    else if (moduleId === "bathymetry") {
      classes = BATHYMETRY_CLASSES.map((c, i) => ({ ...c, key: String(i + 1) }));
    }
    focusTheme.showClasses(classes, "geology", { legendOnly: true });
    positionUnderGeologyIcon();
  }

  function deactivateModule() {
    activateGen += 1;
    clearModuleLayers();
    hideAllPanels();
    setModuleActive(null, null);
    focusTheme.hide();
  }

  async function activateModule(id, opts = {}) {
    document.dispatchEvent(new CustomEvent("river-measure-clear"));
    const mod = GEOLOGY_MODULES.find((m) => m.id === id);
    if (!mod) return;

    const key = opts.key ?? null;
    const allowToggle = opts.toggle !== false;
    if (allowToggle && activeModule === id && (key == null || activeModuleKey === key)) {
      deactivateModule();
      return;
    }

    const gen = ++activateGen;
    if (id !== "spectral_lithology" && id !== "bank_erosion") {
      window.__MM_SCENE__?.hideHydrology?.();
    }
    if (id !== "bank_erosion") {
      state.bankErosionMode = false;
      state.bankErosionTipActive = false;
      root.classList.remove("bank-erosion-mode");
    }
    if (id !== "spectral_lithology") {
      state.lithologyMode = false;
      state.lithologyTipActive = false;
      root.classList.remove("lithology-mode");
      window.__MM_SCENE__?.clearLithologyPick?.();
    }
    if (id !== "joining_streams") {
      state.joiningStreamsMode = false;
      state.joiningStreamsTipActive = false;
      root.classList.remove("joining-streams-mode");
      window.__MM_SCENE__?.setJoiningStreams?.(false);
      window.__MM_JOINING_CARD__?.clear?.();
    }
    if (id !== "main_stem") {
      state.mainStemMode = false;
      root.classList.remove("main-stem-mode");
      window.__MM_SCENE__?.setMainStem?.(false);
    }
    if (id !== "bathymetry") {
      state.bathymetryMode = false;
      root.classList.remove("bathymetry-mode");
      window.__MM_SCENE__?.setBathymetry?.(false);
    }
    setModuleActive(id, key);
    showPanel(id);

    if (id === "joining_streams") {
      try {
        state.joiningStreamsMode = true;
        // Slow POST (~45 s) — start it now so the card has values by first selection
        fetchStreamsBodCod().catch(() => {});
        root.classList.add("joining-streams-mode");
        window.__MM_SCENE__?.setJoiningStreams?.(true);
        if (gen !== activateGen) return;
        enterGeologyFocus(id);
      } catch (err) {
        state.joiningStreamsMode = false;
        root.classList.remove("joining-streams-mode");
        console.warn("[geology] Joining streams:", err);
        deactivateModule();
      }
      return;
    }

    if (id === "main_stem") {
      try {
        state.mainStemMode = true;
        root.classList.add("main-stem-mode");
        const result = window.__MM_SCENE__?.setMainStem?.(true);
        if (gen !== activateGen) return;
        if (result && result.available === false) {
          state.mainStemMode = false;
          root.classList.remove("main-stem-mode");
          hideAllPanels();
          setModuleActive(null, null);
          focusTheme.hide();
          console.warn("[geology] Main stem layer unavailable", result);
        } else {
          enterGeologyFocus(id);
        }
      } catch (err) {
        state.mainStemMode = false;
        root.classList.remove("main-stem-mode");
        hideAllPanels();
        setModuleActive(null, null);
        focusTheme.hide();
        console.warn("[geology] Main stem:", err);
      }
      return;
    }

    if (id === "spectral_lithology") {
      try {
        state.lithologyMode = true;
        root.classList.add("lithology-mode");
        const result = await window.__MM_SCENE__?.showHydrologyLayer?.("geology");
        if (gen !== activateGen) return;
        if (result && result.available === false) {
          state.lithologyMode = false;
          root.classList.remove("lithology-mode");
          focusTheme.hide();
          console.warn("[geology] Spectral lithology layer:", result.message);
        } else {
          enterGeologyFocus(id);
        }
      } catch (err) {
        state.lithologyMode = false;
        root.classList.remove("lithology-mode");
        focusTheme.hide();
        console.warn("[geology] Spectral lithology:", err);
      }
      return;
    }

    if (id === "bank_erosion") {
      try {
        state.hydrologyHidesWater = true;
        state.hydrologyHidesFlood = true;
        state.bankErosionMode = true;
        root.classList.add("bank-erosion-mode");
        let result = await window.__MM_SCENE__?.showHydrologyLayer?.("bank_erosion");
        if (result?.superseded || (!result?.available && result?.ok !== false)) {
          result = await window.__MM_SCENE__?.showHydrologyLayer?.("bank_erosion");
        }
        if (gen !== activateGen) return;
        if (result?.available && result?.ok !== false && !result?.superseded) {
          state.bankErosionMode = true;
          root.classList.add("bank-erosion-mode");
          enterGeologyFocus(id);
        } else {
          state.hydrologyHidesWater = false;
          state.hydrologyHidesFlood = false;
          state.bankErosionMode = false;
          state.bankErosionTipActive = false;
          root.classList.remove("bank-erosion-mode");
          focusTheme.hide();
          console.warn("[geology] Bank erosion layer:", result);
        }
      } catch (err) {
        state.hydrologyHidesWater = false;
        state.hydrologyHidesFlood = false;
        state.bankErosionMode = false;
        state.bankErosionTipActive = false;
        root.classList.remove("bank-erosion-mode");
        focusTheme.hide();
        console.warn("[geology] Bank erosion:", err);
      }
      return;
    }

    if (id === "bathymetry") {
      try {
        state.bathymetryMode = true;
        root.classList.add("bathymetry-mode");
        const result = window.__MM_SCENE__?.setBathymetry?.(true);
        if (gen !== activateGen) return;
        if (result && result.available === false) {
          state.bathymetryMode = false;
          root.classList.remove("bathymetry-mode");
          hideAllPanels();
          setModuleActive(null, null);
          focusTheme.hide();
          console.warn("[geology] Bathymetry layer unavailable", result);
        } else {
          console.info("[geology] Bathymetry on", result?.stats || null);
          enterGeologyFocus(id);
        }
      } catch (err) {
        state.bathymetryMode = false;
        root.classList.remove("bathymetry-mode");
        hideAllPanels();
        setModuleActive(null, null);
        focusTheme.hide();
        console.warn("[geology] Bathymetry:", err);
      }
      return;
    }
  }

  wrap.querySelectorAll("[data-geo-module]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      void activateModule(btn.dataset.geoModule, { key: btn.dataset.geoKey || null });
      positionUnderGeologyIcon();
    });
    btn.addEventListener("pointerdown", (e) => e.stopPropagation());
  });

  function positionUnderGeologyIcon() {
    // Always center horizontally (Geology is first nav icon — anchoring under it shifts left)
    wrap.style.left = "50%";
    wrap.style.transform = "translateX(-50%)";
    if (state.mapFocusKind === "geology" || root.classList.contains("geology-focus")) {
      wrap.classList.add("geology-workspace--top");
      wrap.style.top = `calc(max(14px, env(safe-area-inset-top)) + 12px)`;
      return;
    }
    wrap.classList.remove("geology-workspace--top");
    wrap.style.top = "calc(max(14px, env(safe-area-inset-top)) + 62px)";
  }

  function onResize() {
    if (!wrap.hidden) positionUnderGeologyIcon();
  }

  function onFocusChange() {
    if (!wrap.hidden) positionUnderGeologyIcon();
  }

  return {
    el: wrap,
    open(moduleId = null) {
      wrap.hidden = false;
      root.classList.add("geology-open");
      positionUnderGeologyIcon();
      void wrap.offsetWidth;
      wrap.classList.add("is-open");
      window.addEventListener("resize", onResize);
      document.addEventListener("map-focus-change", onFocusChange);
      // Toolbar only — Main Stem / Bathymetry (and other) panels stay off until clicked.
      if (moduleId) void activateModule(moduleId, { toggle: false });
      else deactivateModule();
    },
    close() {
      wrap.classList.remove("is-open", "geology-workspace--top");
      root.classList.remove("geology-open");
      deactivateModule();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("map-focus-change", onFocusChange);
      wrap.hidden = true;
    },
    isOpen: () => !wrap.hidden,
    getActiveModule: () => activeModule,
    activateModule,
    reposition: positionUnderGeologyIcon,
  };
}
