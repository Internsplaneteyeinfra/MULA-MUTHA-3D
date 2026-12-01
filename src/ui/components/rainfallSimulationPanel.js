import "../../styles/rainfall-simulation.css";
import { CloudDrizzle, Info, X, Play, Pause, RotateCcw } from "lucide";
import { lucideHtml } from "../icons.js";
import { state } from "../../state.js";
import {
  startRainfallSimulation,
  updateRainfallSimulation,
  getRainfallStatus,
  pauseRainfallSimulation,
  resumeRainfallSimulation,
  resetRainfallSimulation,
  setRainfallPlaybackSpeed,
  seekRainfallSimulation,
  stepRainfallSimulation,
  previewSeries,
  getSceneReachGeometry,
  SIM_STATUSES,
  PHASE_STATUSES,
  PLAYBACK_SPEED_PRESETS,
  RAINFALL_DURATION_PRESETS,
} from "../../services/rainfallSimulation/RainfallSimulationService.js";
import {
  composeCoupled,
  flowRiseM,
  getScenarioAdjustments,
  publish,
  readLiveSource,
  resetScenarioAdjustments,
} from "../../services/hydrology/coupledScenario.js";

/**
 * Compact Rainfall Simulation panel — user-facing rainfall + river response.
 * Provenance stays in the info tooltip. Flood Simulation is never invoked.
 */
export function mountRainfallSimulationPanel(root) {
  const dock = document.createElement("div");
  dock.id = "rainfall-left-dock";
  dock.className = "rainfall-left-dock";
  dock.hidden = true;
  root.appendChild(dock);
  const timeline = document.createElement("div");
  timeline.className = "rainfall-timeline map-chrome";
  timeline.hidden = true;
  timeline.setAttribute("aria-label", "Rainfall simulation timeline");
  timeline.innerHTML = `
    <button type="button" class="rainfall-timeline__step" data-timeline-step="-1" aria-label="Previous timestep">‹</button>
    <div class="rainfall-timeline__main">
      <div class="rainfall-timeline__labels">
        <span data-el="sim-date">Simulation not started</span>
        <span data-el="sim-hour">0.00 h</span>
      </div>
      <div class="rainfall-timeline__track">
        <span class="rainfall-timeline__marker rainfall-timeline__marker--rain-start" data-el="rain-start" title="Rainfall starts"></span>
        <span class="rainfall-timeline__marker rainfall-timeline__marker--rain-end" data-el="rain-end" title="Rainfall ends"></span>
        <span class="rainfall-timeline__marker rainfall-timeline__marker--peak-q" data-el="peak-q" title="Peak discharge"></span>
        <span class="rainfall-timeline__marker rainfall-timeline__marker--peak-stage" data-el="peak-stage" title="Peak modelled water level"></span>
        <input type="range" min="0" max="1" step="0.25" value="0" data-el="timeline-range" aria-label="Simulation time" disabled />
      </div>
      <div class="rainfall-timeline__legend"><span>Rain starts</span><span>Rain ends</span><span>Peak flow / level</span></div>
    </div>
    <button type="button" class="rainfall-timeline__step" data-timeline-step="1" aria-label="Next timestep">›</button>
  `;
  root.appendChild(timeline);

  const panel = document.createElement("section");
  panel.className = "rainfall-panel";
  panel.setAttribute("aria-label", "Rainfall Simulation");
  dock.appendChild(panel);

  panel.innerHTML = `
    <div class="rainfall-mode-row" role="group" aria-label="Rain simulation modes">
      <button type="button" data-rain-sim="hydrograph" title="Hydrograph simulation">Hydrograph</button>
      <button type="button" data-rain-sim="discharge" title="Discharge simulation">Discharge</button>
    </div>
    <header class="rainfall-panel__head">
      <span class="rainfall-panel__icon" aria-hidden="true">${lucideHtml(CloudDrizzle, { size: 16 })}</span>
      <div class="rainfall-panel__titles">
        <strong>RAINFALL SIMULATION</strong>
        <small>Mula–Mutha River Response</small>
      </div>
      <div class="rainfall-panel__actions">
        <button type="button" class="rainfall-icon-btn" data-act="info" aria-label="About this model" title="About this model">
          ${lucideHtml(Info, { size: 13 })}
        </button>
        <button type="button" class="rainfall-icon-btn" data-act="close" aria-label="Close panel" title="Close">
          ${lucideHtml(X, { size: 13 })}
        </button>
      </div>
    </header>
    <div class="rainfall-status" data-status="READY" data-el="status">READY</div>
    <div class="rainfall-status rainfall-status--couple" data-status="READY" data-el="couple">READY</div>

    <div class="rainfall-section">
      <p class="rainfall-section__label">Rainfall Event</p>
      <div class="rainfall-field">
        <div class="rainfall-field__row"><span>Total rainfall</span><b data-el="depth-label">10.0 mm</b></div>
        <input type="range" min="0" max="800" step="0.1" value="36" data-el="depth" aria-label="Total rainfall in millimetres" />
      </div>
      <div class="rainfall-field">
        <div class="rainfall-field__row"><span>Rainfall duration</span><b data-el="dur-label">6.0 h</b></div>
        <select data-el="dur" aria-label="Rainfall event duration">
          ${RAINFALL_DURATION_PRESETS.map((hours) => `<option value="${hours}"${hours === 6 ? " selected" : ""}>${hours === 168 ? "7 days" : `${hours} hours`}</option>`).join("")}
        </select>
      </div>
      <div class="rainfall-field">
        <div class="rainfall-field__row"><span>Simulation period</span><b data-el="period-label">24 h</b></div>
        <select data-el="period" aria-label="Simulation period">
          ${RAINFALL_DURATION_PRESETS.map((hours) => `<option value="${hours}"${hours === 24 ? " selected" : ""}>${hours === 168 ? "7 days" : `${hours} hours`}</option>`).join("")}
        </select>
      </div>
      <div class="rainfall-field">
        <div class="rainfall-field__row"><span>Rainfall pattern</span></div>
        <select data-el="distribution" aria-label="Rainfall time distribution">
          <option value="uniform">Uniform</option>
          <option value="front-loaded">Front-loaded</option>
          <option value="center-peaked">Center-peaked</option>
          <option value="back-loaded">Back-loaded</option>
        </select>
      </div>
      <div class="rainfall-readout">
        <div class="rainfall-readout__card rainfall-readout__card--wide">
          <div class="rainfall-field__row"><span>Average intensity</span><strong data-el="intensity">6.00 mm/hr</strong></div>
          <input type="range" min="0" max="133.3" step="0.1" value="6" data-el="intensity-control" aria-label="Average rainfall intensity in millimetres per hour" />
        </div>
        <div class="rainfall-readout__card"><span>Accumulated</span><strong data-el="accumulated">0.0 mm</strong></div>
        <div class="rainfall-readout__card"><span>Current intensity</span><strong data-el="current-intensity">0.00 mm/hr</strong></div>
        <div class="rainfall-readout__card"><span>Rain remaining</span><strong data-el="remaining">6.0 h</strong></div>
      </div>
    </div>
    <div class="rainfall-section">
      <p class="rainfall-section__label">Upstream Scenario Inflow</p>
      <div class="rainfall-field">
        <div class="rainfall-field__row"><span>Scenario discharge</span><b data-el="upstream-label">— m³/s</b></div>
        <input type="range" min="0" max="3000" step="5" value="15" data-el="upstream" aria-label="Scenario upstream discharge in cubic metres per second" />
      </div>
      <small class="rainfall-note">Scenario input only; rainfall runoff is added once downstream.</small>
    </div>

    <div class="rainfall-controls">
      <button type="button" class="rainfall-btn rainfall-btn--primary" data-act="start">
        ${lucideHtml(Play, { size: 12 })} Start
      </button>
      <button type="button" class="rainfall-btn" data-act="pause" disabled>
        ${lucideHtml(Pause, { size: 12 })} Pause
      </button>
      <button type="button" class="rainfall-btn" data-act="resume" disabled>Resume</button>
      <button type="button" class="rainfall-btn" data-act="reset" disabled>
        ${lucideHtml(RotateCcw, { size: 12 })} Reset
      </button>
    </div>
    <div class="rainfall-speed rainfall-speed--compact" role="group" aria-label="Playback speed">
      ${PLAYBACK_SPEED_PRESETS.map(
        (s) =>
          `<button type="button" class="rainfall-speed__btn${s === 1 ? " is-active" : ""}" data-speed="${s}">${s}×</button>`,
      ).join("")}
    </div>

    <div class="rainfall-section">
      <p class="rainfall-section__label">River Response</p>
      <div class="rainfall-metrics rainfall-metrics--primary">
        <div class="rainfall-metric"><span>Source discharge</span><strong data-m="SrcQ">—</strong></div>
        <div class="rainfall-metric"><span>Scenario discharge</span><strong data-m="ScenQ">—</strong></div>
        <div class="rainfall-metric"><span>Rainfall runoff</span><strong data-m="Runoff">0 m³/s</strong></div>
        <div class="rainfall-metric"><span>Current discharge</span><strong data-m="CombQ">—</strong></div>
        <div class="rainfall-metric"><span>Peak discharge</span><strong data-m="PeakQ">—</strong></div>
        <div class="rainfall-metric"><span>Water-level rise</span><strong data-m="dStage">+0.00 m</strong></div>
        <div class="rainfall-metric"><span>Peak modelled level</span><strong data-m="PeakStage">—</strong></div>
        <div class="rainfall-metric"><span>River water level</span><strong data-m="Stage">—</strong></div>
        <div class="rainfall-metric"><span>River volume</span><strong data-m="VolExtra">—</strong></div>
        <div class="rainfall-metric"><span>Floodplain volume</span><strong data-m="VolFlood">N/A</strong></div>
        <div class="rainfall-metric"><span>Left-bank spread</span><strong data-m="Left">N/A</strong></div>
        <div class="rainfall-metric"><span>Right-bank spread</span><strong data-m="Right">N/A</strong></div>
        <div class="rainfall-metric"><span>Maximum spread</span><strong data-m="Spread">N/A</strong></div>
        <div class="rainfall-metric"><span>Floodplain area</span><strong data-m="Flood" class="is-na">N/A</strong></div>
        <div class="rainfall-metric"><span>Affected length</span><strong data-m="AffKm">—</strong></div>
      </div>
      <div class="rainfall-peak-line">
        <span>Max water-level rise</span>
        <strong data-m="peakDs">—</strong>
      </div>
      <div class="rainfall-flood-status"><span>Flood status</span><strong data-el="flood-status">Thresholds not set</strong></div>
      <details class="rainfall-thresholds">
        <summary>Set scenario stage thresholds</summary>
        <small>Relative model level (m), not official warning levels. Enter all four in increasing order.</small>
        <div class="rainfall-thresholds__grid">
          <label>Warning <input type="number" min="0" step="0.01" data-threshold="warning" /></label>
          <label>Moderate <input type="number" min="0" step="0.01" data-threshold="moderate" /></label>
          <label>Major <input type="number" min="0" step="0.01" data-threshold="major" /></label>
          <label>Severe <input type="number" min="0" step="0.01" data-threshold="severe" /></label>
        </div>
      </details>
    </div>

    <div class="rainfall-section">
      <p class="rainfall-section__label">Response Graph</p>
      <div class="rainfall-chart-tabs" role="tablist">
        <button type="button" class="is-active" data-chart="stage">Water level</button>
        <button type="button" data-chart="discharge">Discharge</button>
        <button type="button" data-chart="rain">Rain</button>
        <button type="button" data-chart="area">Flooded area</button>
      </div>
      <canvas class="rainfall-chart" data-el="chart" width="280" height="96" aria-label="River response graph"></canvas>
    </div>

    <div class="rainfall-info-pop" data-el="info" hidden>
      SCENARIO ESTIMATE / UNCALIBRATED, not live or engineering-verified. Rainfall uses
      a depth-normalized SCS-CN loss model and routed triangular unit hydrograph. The
      upstream slider is a scenario boundary; lateral runoff is added once. Stage uses
      assumed quasi-steady Manning parameters. Connected flood spread uses the sampled
      FABDEM DTM, not a 2D hydraulic solver. Relative level is not MSL; local calibration,
      surveyed sections, bridge hydraulics and verified warning thresholds are unavailable.
    </div>
  `;

  const el = (sel) => panel.querySelector(sel);
  // Tiles that start without a value stay hidden until the simulation produces one.
  panel.querySelectorAll(".rainfall-metric strong[data-m]").forEach((node) => {
    if (node.textContent.trim() === "N/A") node.closest(".rainfall-metric").style.display = "none";
  });
  const depthInput = el('[data-el="depth"]');
  const intensityInput = el('[data-el="intensity-control"]');
  const durInput = el('[data-el="dur"]');
  const periodInput = el('[data-el="period"]');
  const distributionInput = el('[data-el="distribution"]');
  const upstreamInput = el('[data-el="upstream"]');
  const chartCanvas = el('[data-el="chart"]');
  const ctx = chartCanvas.getContext("2d");
  const timelineRange = timeline.querySelector('[data-el="timeline-range"]');

  let simId = state.rainfallSim?.id || null;
  let status = state.rainfallSim?.status || SIM_STATUSES.READY;
  let phase = state.rainfallSim?.phase || PHASE_STATUSES.READY;
  let series = state.rainfallSim?.series || null;
  let chartMode = state.rainfallSim?.chartMode || "stage";
  let playbackMult = state.rainfallSim?.playbackMult || 1;
  let raf = 0;
  let generation = 0;
  let applyingRiver = false;
  let areaHistory = state.rainfallSim?.areaHistory || [];
  let areaSampleFrame = 0;
  const initialQ = readLiveSource();
  const initialBaseflow = initialQ.qChainage ?? initialQ.qOut ?? initialQ.qUp;
  upstreamInput.value = String(Math.round(Math.min(3000, Math.max(0, Number.isFinite(initialBaseflow) ? initialBaseflow : 15))));

  function depthMm() {
    return Number(depthInput.value) || 0;
  }
  function durationHours() {
    return Number(durInput.value) || 6;
  }
  function simulationPeriodHours() {
    return Number(periodInput.value) || 24;
  }
  function distribution() {
    return distributionInput.value || "uniform";
  }

  function syncSpeedButtons() {
    panel.querySelectorAll("[data-speed]").forEach((b) => {
      b.classList.toggle("is-active", Math.abs(Number(b.getAttribute("data-speed")) - playbackMult) < 1e-6);
    });
  }

  function syncLabels() {
    const d = depthMm();
    const h = durationHours();
    const i = h > 0 ? d / h : 0;
    intensityInput.max = String(Math.max(0, 800 / h));
    intensityInput.value = String(i);
    el('[data-el="depth-label"]').textContent = `${d.toFixed(1)} mm`;
    el('[data-el="dur-label"]').textContent = h === 168 ? "7 days" : `${h.toFixed(1)} h`;
    const period = simulationPeriodHours();
    el('[data-el="period-label"]').textContent = period === 168 ? "7 days" : `${period} h`;
    el('[data-el="intensity"]').textContent = `${i.toFixed(2)} mm/hr`;
    el('[data-el="upstream-label"]').textContent = `${Number(upstreamInput.value || 0).toFixed(0)} m³/s`;
    const current = state.rainfallSim?.lastSnap;
    const elapsed = Number(current?.elapsed_hours) || 0;
    el('[data-el="accumulated"]').textContent = `${Number(current?.rainfall_completed_mm || 0).toFixed(1)} mm`;
    el('[data-el="current-intensity"]').textContent = `${Number(current?.current?.rainMmHr || 0).toFixed(2)} mm/hr`;
    el('[data-el="remaining"]').textContent = `${Math.max(0, h - elapsed).toFixed(1)} h`;
  }

  function recordFloodArea() {
    areaSampleFrame = 0;
    const stats = window.__MM_SCENE__?.floodLayer?.userData?.floodStats;
    const snap = state.rainfallSim?.lastSnap;
    const areaKm2 = Number(stats?.areaKm2);
    const tHours = Number(snap?.elapsed_hours);
    if (!Number.isFinite(areaKm2) || !Number.isFinite(tHours)) return;
    const last = areaHistory.at(-1);
    if (last && Math.abs(last.areaKm2 - areaKm2) < 1e-5 && tHours - last.tHours < 1) return;
    areaHistory = [...areaHistory, { tHours, areaKm2 }].slice(-800);
    if (state.rainfallSim) state.rainfallSim.areaHistory = areaHistory;
    if (chartMode === "area") drawChart(snap);
  }

  function scheduleFloodAreaSample() {
    if (areaSampleFrame) cancelAnimationFrame(areaSampleFrame);
    areaSampleFrame = requestAnimationFrame(recordFloodArea);
  }

  function syncTimeline(snap) {
    const activeSnap = snap || state.rainfallSim?.lastSnap;
    timeline.hidden = dock.hidden || !simId || !activeSnap;
    if (timeline.hidden) return;
    const total = Math.max(0.25, Number(activeSnap.total_hours) || 0.25);
    const elapsed = Math.min(total, Math.max(0, Number(activeSnap.elapsed_hours) || 0));
    const step = Number(activeSnap.meta?.input?.dtHours) || 0.25;
    timelineRange.max = String(total);
    timelineRange.step = String(step);
    timelineRange.value = String(elapsed);
    timelineRange.disabled = false;
    const start = new Date(activeSnap.simulation_started_at || Date.now());
    const simulated = new Date(start.getTime() + elapsed * 3600000);
    timeline.querySelector('[data-el="sim-date"]').textContent =
      Number.isNaN(simulated.getTime()) ? "Scenario time" : simulated.toLocaleString("en-IN");
    timeline.querySelector('[data-el="sim-hour"]').textContent = `${elapsed.toFixed(2)} / ${total.toFixed(2)} h`;

    const place = (selector, hours) => {
      const marker = timeline.querySelector(selector);
      marker.style.left = `${Math.max(0, Math.min(100, (Number(hours) || 0) / total * 100))}%`;
    };
    place('[data-el="rain-start"]', 0);
    place('[data-el="rain-end"]', activeSnap.storm_end_hours);
    const peakTime = activeSnap.peak?.tHours ?? activeSnap.peak_metrics?.time_hours ?? 0;
    place('[data-el="peak-q"]', peakTime);
    place('[data-el="peak-stage"]', peakTime);
  }

  function friendlyPhase(p) {
    if (!p) return status;
    if (p === PHASE_STATUSES.READY || p === "READY") return "READY";
    if (p === PHASE_STATUSES.PAUSED || p === "PAUSED") return "PAUSED";
    if (p === PHASE_STATUSES.RAINING || p === "RAINING") return "RAINING";
    if (p === PHASE_STATUSES.STABILIZED || p === "STABILIZED") return "DONE";
    if (p === PHASE_STATUSES.HORIZON_REACHED) return "DONE";
    if (status === SIM_STATUSES.COMPLETED) return "DONE";
    if (p === PHASE_STATUSES.PEAK_RESPONSE) return "PEAK";
    if (p === PHASE_STATUSES.RIVER_RECESSION) return "RECEDING";
    if (p === PHASE_STATUSES.RIVER_RISING) return "RISING";
    if (p === PHASE_STATUSES.RUNOFF_ROUTING) return "ROUTING";
    return String(p);
  }

  function setStatus(s, phaseLabel) {
    status = s;
    if (phaseLabel) phase = phaseLabel;
    const badge = el('[data-el="status"]');
    const display = friendlyPhase(phase || s);
    badge.dataset.status = String(phase || s).replace(/\s+/g, "_");
    badge.textContent = display;
    const running = s === SIM_STATUSES.RUNNING;
    const paused = s === SIM_STATUSES.PAUSED;
    const ready = s === SIM_STATUSES.READY;
    el('[data-act="start"]').disabled = running;
    el('[data-act="pause"]').disabled = !running;
    el('[data-act="resume"]').disabled = !paused;
    el('[data-act="reset"]').disabled = ready && !simId;
    if (state.rainfallSim) {
      state.rainfallSim.status = s;
      state.rainfallSim.phase = phase;
      state.rainfallSim.id = simId;
    }
  }

  function setMetric(key, text, na = false) {
    const node = el(`[data-m="${key}"]`);
    if (!node) return;
    const missing = !!na || text === "N/A";
    node.textContent = text;
    node.classList.toggle("is-na", missing);
    // River Response: a tile with no value is hidden; it reappears (and updates every
    // simulation tick) as soon as the model produces a value.
    const tile = node.closest(".rainfall-metric");
    if (tile) tile.style.display = missing ? "none" : "";
  }

  function fmtVol(n) {
    if (!Number.isFinite(Number(n))) return "—";
    return `${Math.round(Number(n)).toLocaleString()} m³`;
  }

  /** All primary metrics from snap.result (single source of truth). */
  function applyMetrics(sample, snap) {
    const r = snap?.result;
    const totals = snap?.meta?.totals || series?.meta?.totals;
    const peak = snap?.peak || null;
    setMetric(
      "PeakQ",
      Number.isFinite(Number(peak?.Q_m3s ?? totals?.peakQm3s))
        ? `${Number(peak?.Q_m3s ?? totals?.peakQm3s).toFixed(1)} m³/s`
        : "—",
    );
    setMetric(
      "PeakStage",
      Number.isFinite(Number(peak?.stageM ?? totals?.peakStageM))
        ? `${Number(peak?.stageM ?? totals?.peakStageM).toFixed(2)} m rel`
        : "—",
    );
    const peakDs = r?.maximum_stage_rise_m ?? totals?.peakDeltaStageM;
    if (peakDs != null && Number.isFinite(Number(peakDs))) {
      setMetric("peakDs", `${Number(peakDs) >= 0 ? "+" : ""}${Number(peakDs).toFixed(3)} m`);
    } else {
      setMetric("peakDs", "—");
    }

    const cur = r || sample;
    if (!cur && !sample) {
      paintView(composeCoupled({
        active: false, running: false, paused: false, status, runoffQ: 0, engineRiseM: 0,
        rainMmHr: 0, volumeExtraM3: null, volumeM3: null, affectedKm: null, peakRiseM: null,
      }));
      syncTimeline(snap);
      return;
    }

    paintView(composeCoupled(coupledSample(sample, snap)));
    syncTimeline(snap);
  }

  function paintView(view) {
    if (!view) return;
    paintCouple(view);
    paintFloodStatus(view);
    const fill = state.riverFill?.ownsVisual ? state.riverFill : null;
    const sourceQ = fill?.sourceQ ?? view.sourceQ;
    const runoffQ = fill ? fill.runoffQ : view.runoffQ;
    const combinedQ = fill?.qIn ?? view.combinedQ;
    const rise = fill?.riseM ?? view.visualRiseM ?? 0;
    const stage = fill?.stageRel ?? view.simulatedStageRel ?? view.modelStageM;
    setMetric("SrcQ", Number.isFinite(sourceQ) ? `${sourceQ.toFixed(1)} m³/s` : "N/A", !Number.isFinite(sourceQ));
    const scenarioQ = Number(view.upstreamQ) + (view.dischargeDeltaM3s || 0);
    setMetric("ScenQ", Number.isFinite(fill?.scenarioQ) ? `${fill.scenarioQ.toFixed(1)} m³/s` : Number.isFinite(scenarioQ) ? `${scenarioQ.toFixed(1)} m³/s` : "N/A");
    setMetric("Runoff", Number.isFinite(runoffQ) ? `${runoffQ.toFixed(1)} m³/s` : "0.0 m³/s");
    setMetric("CombQ", Number.isFinite(combinedQ) ? `${combinedQ.toFixed(1)} m³/s` : "N/A", !Number.isFinite(combinedQ));
    setMetric("dStage", `${rise >= 0 ? "+" : ""}${Number(rise).toFixed(3)} m`);
    setMetric("Stage", Number.isFinite(stage) ? `${stage.toFixed(2)} m rel` : "N/A", !Number.isFinite(stage));

    const volX = fill?.volumeRiverM3 ?? view.volumeExtraM3;
    const aff = fill?.affectedKm ?? view.affectedLengthKm;
    setMetric("VolExtra", volX != null ? `${fmtVol(volX)}` : "N/A", volX == null);
    const inundation = window.__MM_SCENE__?.floodLayer?.userData?.floodStats || null;
    const leftM = fill?.leftM ?? inundation?.leftM;
    const rightM = fill?.rightM ?? inundation?.rightM;
    const maxM = fill?.maxM ?? inundation?.maxM;
    const areaKm2 = fill?.areaKm2 ?? inundation?.areaKm2;
    const volumeFlood = fill?.volumeFloodM3 ?? inundation?.volumeM3;
    setMetric("VolFlood", volumeFlood != null ? `${fmtVol(volumeFlood)}` : "N/A", volumeFlood == null);
    setMetric("Left", leftM != null ? `${leftM.toFixed(0)} m` : "N/A", leftM == null);
    setMetric("Right", rightM != null ? `${rightM.toFixed(0)} m` : "N/A", rightM == null);
    setMetric("Spread", maxM != null ? `${maxM.toFixed(0)} m` : "N/A", maxM == null);
    setMetric(
      "Flood",
      areaKm2 != null ? `${areaKm2.toFixed(3)} km²` : "N/A",
      areaKm2 == null,
    );
    setMetric(
      "AffKm",
      aff != null ? `${Number(aff).toFixed(2)} km` : "N/A",
      aff == null,
    );
  }

  function paintFloodStatus(view) {
    const node = el('[data-el="flood-status"]');
    const levels = ["warning", "moderate", "major", "severe"].map((key) => {
      const raw = panel.querySelector(`[data-threshold="${key}"]`).value.trim();
      const value = raw === "" ? null : Number(raw);
      return Number.isFinite(value) ? value : null;
    });
    if (levels.some((value) => value == null)) {
      node.textContent = "Scenario thresholds not set";
      return;
    }
    if (!(levels[0] < levels[1] && levels[1] < levels[2] && levels[2] < levels[3])) {
      node.textContent = "Thresholds must increase";
      return;
    }
    const level = Number(view.modelStageM);
    if (!Number.isFinite(level)) {
      node.textContent = "Model level unavailable";
      return;
    }
    const classes = ["Normal", "Warning", "Moderate Flood", "Major Flood", "Severe Flood"];
    const index = level >= levels[3] ? 4 : level >= levels[2] ? 3 : level >= levels[1] ? 2 : level >= levels[0] ? 1 : 0;
    node.textContent = `${classes[index]} · scenario only`;
  }

  function coupledSample(sample, snap) {
    const cur = sample || snap?.current_sample || snap?.result?.current_sample || null;
    const running = status === SIM_STATUSES.RUNNING;
    const paused = status === SIM_STATUSES.PAUSED;
    const active = running || paused || status === SIM_STATUSES.COMPLETED;
    return {
      active,
      running,
      paused,
      status,
      runoffQ: Number(cur?.qDirect_m3s) || 0,
      engineRiseM: Number(cur?.deltaStageM ?? snap?.result?.current_stage_rise_m) || 0,
      upstreamQ: Number(snap?.meta?.input?.baseflowM3s),
      modelStageM: Number(cur?.stageM),
      rainMmHr: Number(cur?.rainMmHr ?? snap?.result?.rainfall_intensity_mm_hr) || 0,
      volumeExtraM3: snap?.result?.additional_volume_m3 ?? cur?.volumeExtraM3 ?? null,
      volumeM3: snap?.result?.current_volume_m3 ?? cur?.volumeM3 ?? null,
      affectedKm: snap?.result?.affected_length_km ?? cur?.affectedLengthKm ?? null,
      peakRiseM: snap?.result?.maximum_stage_rise_m ?? null,
    };
  }

  function paintCouple(view) {
    const badge = el('[data-el="couple"]');
    if (!badge) return;
    const labels = {
      COUPLED: "COUPLED SIMULATION ACTIVE",
      RAINFALL: "RAINFALL ACTIVE",
      HYDROLOGY: "HYDROLOGY ACTIVE",
      PAUSED: "PAUSED",
      READY: "READY",
    };
    const mode = view?.mode || "READY";
    badge.dataset.status = mode;
    badge.textContent = labels[mode] || mode;
  }

  function sourceBaseflow() {
    return Math.max(0, Math.min(3000, Number(upstreamInput.value) || 0));
  }

  async function applyRiver(sample, snap) {
    if (applyingRiver) return;
    applyingRiver = true;
    try {
      const scene = window.__MM_SCENE__;
      const view = publish(coupledSample(sample, snap));
      const rainI = view.rainMmHr || 0;
      scene?.rainfallSimParticles?.setFromIntensity?.(rainI, {
        waterY: 9.4 + (view.visualRiseM || 0),
      });
      if (rainI > 0) scene?.riverRain?.setIntensity?.(0.01, 0);
      else scene?.riverRain?.setIntensity?.(null);
    } finally {
      applyingRiver = false;
    }
  }

  function drawChart(snap) {
    const w = chartCanvas.width;
    const h = chartCanvas.height;
    ctx.clearRect(0, 0, w, h);
    const fillSeries = state.riverFill?.series;
    if (fillSeries?.length) {
      const ys = fillSeries.map((p) => {
        if (chartMode === "discharge") return Number(p.qIn) || 0;
        if (chartMode === "rain") return Number(p.rain) || 0;
        if (chartMode === "area") return Number(p.areaKm2) || 0;
        return Number(p.riseM) || 0;
      });
      strokeSeries(fillSeries.map((p) => p.tHours), ys, state.riverFill.durationH || 1, state.riverFill.tHours);
      return;
    }
    const pts =
      series?.samples ||
      snap?.series ||
      previewSeries({
        depthMm: depthMm(),
        durationHours: durationHours(),
        simulationPeriodHours: simulationPeriodHours(),
        distribution: distribution(),
        baseflowM3s: sourceBaseflow(),
      }).samples;
    if (chartMode === "area") {
      if (areaHistory.length > 0) {
        strokeSeries(
          areaHistory.map((point) => point.tHours),
          areaHistory.map((point) => point.areaKm2),
          snap?.total_hours || areaHistory.at(-1).tHours,
          snap?.elapsed_hours,
        );
        return;
      }
      ctx.fillStyle = "rgba(180, 210, 220, 0.8)";
      ctx.font = "11px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText("Connected DTM area is sampled during playback", 12, h / 2);
      return;
    }
    if (!pts?.length) return;

    const stormEnd =
      snap?.storm_end_hours ?? series?.meta?.input?.durationHours ?? durationHours();
    const src = readLiveSource();
    const sourceQ = src.qChainage ?? src.qOut ?? src.qUp;
    const scenarioBaseflow = Number(
      snap?.meta?.input?.baseflowM3s ?? series?.meta?.input?.baseflowM3s ?? sourceBaseflow(),
    );
    const adj = getScenarioAdjustments();
    const xs = pts.map((p) => p.tHours);
    const ys = pts.map((p) => {
      if (chartMode === "discharge") {
        const runoff = Number(p.qDirect_m3s) || 0;
        return Number.isFinite(scenarioBaseflow)
          ? scenarioBaseflow + runoff + adj.dischargeDeltaM3s
          : Number(p.Q_m3s) || 0;
      }
      if (chartMode === "rain") return Number(p.rainMmHr) || 0;
      return flowRiseM(sourceQ, Number(p.qDirect_m3s) || 0, adj.dischargeDeltaM3s, p.deltaStageM) + adj.stageAdjustM;
    });
    const x0 = xs[0];
    const x1 = xs[xs.length - 1] || 1;
    const padL = 8;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    let yMin = Math.min(...ys, 0);
    let yMax = Math.max(...ys, 0.01);
    if (chartMode === "discharge") yMax = Math.max(yMax, 3000);
    if (yMax === yMin) yMax = yMin + 0.01;
    const xAt = (t) => padL + ((t - x0) / (x1 - x0)) * (w - padL - padR);

    // Rain period shade
    ctx.fillStyle = "rgba(90, 170, 220, 0.12)";
    ctx.fillRect(xAt(x0), padT, Math.max(0, xAt(stormEnd) - xAt(x0)), h - padT - padB);

    ctx.strokeStyle = "rgba(90, 160, 185, 0.25)";
    ctx.beginPath();
    ctx.moveTo(padL, h - padB);
    ctx.lineTo(w - padR, h - padB);
    ctx.stroke();
    ctx.strokeStyle = chartMode === "discharge" ? "#7ee0a8" : chartMode === "rain" ? "#9ecbff" : "#5ee0f5";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const x = xAt(xs[i]);
      const y = padT + (h - padT - padB) - ((ys[i] - yMin) / (yMax - yMin)) * (h - padT - padB);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Rain end marker
    ctx.strokeStyle = "rgba(200, 180, 255, 0.55)";
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(xAt(stormEnd), padT);
    ctx.lineTo(xAt(stormEnd), h - padB);
    ctx.stroke();
    ctx.setLineDash([]);

    const tNow = snap?.elapsed_hours;
    if (Number.isFinite(tNow) && status !== SIM_STATUSES.READY) {
      ctx.strokeStyle = "rgba(255, 210, 100, 0.9)";
      ctx.beginPath();
      ctx.moveTo(xAt(tNow), padT);
      ctx.lineTo(xAt(tNow), h - padB);
      ctx.stroke();
    }

    ctx.fillStyle = "rgba(160, 190, 205, 0.65)";
    ctx.font = "9px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("0 h", padL, h - 2);
    ctx.fillText(`${x1.toFixed(0)} h`, w - padR - 22, h - 2);
    if (chartMode === "discharge") {
      ctx.fillStyle = "rgba(160, 190, 205, 0.78)";
      ctx.fillText("3,000 m³/s", padL + 2, padT + 8);
      ctx.fillText("0", padL + 2, h - padB - 2);
    }
  }

  function strokeSeries(xs, ys, xEnd, tNow) {
    const w = chartCanvas.width;
    const h = chartCanvas.height;
    const padL = 8;
    const padR = 8;
    const padT = 8;
    const padB = 14;
    const x0 = xs[0] ?? 0;
    const x1 = xEnd || xs[xs.length - 1] || 1;
    let yMin = Math.min(...ys, 0);
    let yMax = Math.max(...ys, 0.01);
    if (yMax === yMin) yMax = yMin + 0.01;
    const xAt = (t) => padL + ((t - x0) / Math.max(1e-6, x1 - x0)) * (w - padL - padR);
    ctx.strokeStyle = "rgba(90, 160, 185, 0.25)";
    ctx.beginPath();
    ctx.moveTo(padL, h - padB);
    ctx.lineTo(w - padR, h - padB);
    ctx.stroke();
    ctx.strokeStyle = chartMode === "discharge" ? "#7ee0a8" : chartMode === "rain" ? "#9ecbff" : chartMode === "area" ? "#f0d080" : "#5ee0f5";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const x = xAt(xs[i]);
      const y = padT + (h - padT - padB) - ((ys[i] - yMin) / (yMax - yMin)) * (h - padT - padB);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    if (xs.length === 1) {
      const y = padT + (h - padT - padB) - ((ys[0] - yMin) / (yMax - yMin)) * (h - padT - padB);
      ctx.fillStyle = chartMode === "area" ? "#f0d080" : "#5ee0f5";
      ctx.beginPath();
      ctx.arc(xAt(xs[0]), y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
    if (Number.isFinite(tNow)) {
      ctx.strokeStyle = "rgba(255, 210, 100, 0.9)";
      ctx.beginPath();
      ctx.moveTo(xAt(tNow), padT);
      ctx.lineTo(xAt(tNow), h - padB);
      ctx.stroke();
    }
    ctx.fillStyle = "rgba(160, 190, 205, 0.65)";
    ctx.font = "9px ui-sans-serif, system-ui, sans-serif";
    ctx.fillText("0 h", padL, h - 2);
    ctx.fillText(`${x1.toFixed(0)} h`, w - padR - 22, h - 2);
  }

  function persist(snap) {
    state.rainfallSim = {
      id: simId,
      status,
      phase,
      series: series || (snap ? { samples: snap.series, meta: snap.meta } : null),
      lastSnap: snap || null,
      depthMm: depthMm(),
      durationHours: durationHours(),
      simulationPeriodHours: simulationPeriodHours(),
      distribution: distribution(),
      baseflowM3s: sourceBaseflow(),
      areaHistory,
      chartMode,
      playbackMult,
    };
    syncLabels();
  }

  async function tick() {
    if (!simId || status === SIM_STATUSES.READY) return;
    const run = generation;
    try {
      const snap = await getRainfallStatus(simId);
      if (run !== generation) return;
      status = snap.status;
      phase = snap.phase || phase;
      setStatus(status, phase);
      series = { samples: snap.series, meta: snap.meta };
      applyMetrics(snap.current, snap);
      const done = status === SIM_STATUSES.COMPLETED;
      await applyRiver(snap.current, snap, { settled: done });
      drawChart(snap);
      persist(snap);
      scheduleFloodAreaSample();
      if (status === SIM_STATUSES.RUNNING) {
        raf = requestAnimationFrame(() => void tick());
      } else {
        raf = 0;
        if (done && snap.current) {
          window.__MM_SCENE__?.rainfallSimParticles?.setFromIntensity?.(0);
          window.__MM_SCENE__?.settleHydrologySimulation?.();
        }
      }
    } catch (err) {
      console.warn("[rainfall-sim]", err);
      raf = 0;
    }
  }

  function stopLoop() {
    generation += 1;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  async function onStart() {
    stopLoop();
    try {
      const snap = await startRainfallSimulation({
        depthMm: depthMm(),
        durationHours: durationHours(),
        simulationPeriodHours: simulationPeriodHours(),
        distribution: distribution(),
        playbackSpeed: playbackMult,
        baseflowM3s: sourceBaseflow(),
        reachGeometry: getSceneReachGeometry(),
      });
      simId = snap.simulation_id;
      areaHistory = [];
      series = { samples: snap.series, meta: snap.meta };
      setStatus(SIM_STATUSES.RUNNING, snap.phase || PHASE_STATUSES.RAINING);
      syncTimeline(snap);
      applyMetrics(snap.current, snap);
      window.__MM_SCENE__?.rainfallSimParticles?.clear?.();
      await applyRiver(snap.current, snap);
      drawChart(snap);
      persist(snap);
      scheduleFloodAreaSample();
      raf = requestAnimationFrame(() => void tick());
    } catch (err) {
      console.warn("[rainfall-sim] start failed", err);
      setStatus(SIM_STATUSES.READY, PHASE_STATUSES.READY);
    }
  }

  async function onPause() {
    if (!simId) return;
    const snap = await pauseRainfallSimulation(simId);
    stopLoop();
    setStatus(snap.status, snap.phase);
    syncTimeline(snap);
    applyMetrics(snap.current, snap);
    drawChart(snap);
    persist(snap);
    window.__MM_SCENE__?.rainfallSimParticles?.setPaused?.(true);
  }

  async function onResume() {
    if (!simId) return;
    window.__MM_SCENE__?.rainfallSimParticles?.setPaused?.(false);
    const snap = await resumeRainfallSimulation(simId);
    setStatus(snap.status, snap.phase);
    syncTimeline(snap);
    persist(snap);
    raf = requestAnimationFrame(() => void tick());
  }

  async function onReset() {
    stopLoop();
    if (simId) {
      try {
        await resetRainfallSimulation(simId);
      } catch {
        /* ignore */
      }
    }
    simId = null;
    series = null;
    areaHistory = [];
    phase = PHASE_STATUSES.READY;
    setStatus(SIM_STATUSES.READY, PHASE_STATUSES.READY);
    timeline.hidden = true;
    persist(null);
    if (areaSampleFrame) cancelAnimationFrame(areaSampleFrame);
    areaSampleFrame = 0;
    resetScenarioAdjustments();
    window.__MM_SCENE__?.riverRain?.setPaused?.(false);
    window.__MM_SCENE__?.riverRain?.setIntensity?.(null);
    window.__MM_SCENE__?.rainfallSimParticles?.setPaused?.(false);
    window.__MM_SCENE__?.rainfallSimParticles?.clear?.();
    applyMetrics(null, null);
    setMetric("peakDs", "—");
    drawChart(null);
    persist(null);
  }

  async function applySpeed(mult) {
    playbackMult = Math.max(0.1, Math.min(120, Number(mult) || 1));
    syncSpeedButtons();
    if (simId && status !== SIM_STATUSES.READY) {
      try {
        const snap = await setRainfallPlaybackSpeed(simId, playbackMult);
        setStatus(snap.status, snap.phase);
        persist(snap);
      } catch (err) {
        console.warn("[rainfall-sim] speed", err);
      }
    }
    if (state.rainfallSim) state.rainfallSim.playbackMult = playbackMult;
  }

  let updateTimer = 0;
  function onParamsChanged() {
    syncLabels();
    if (simId && status !== SIM_STATUSES.READY) {
      areaHistory = [];
      if (areaSampleFrame) cancelAnimationFrame(areaSampleFrame);
      areaSampleFrame = 0;
    }
    clearTimeout(updateTimer);
    updateTimer = window.setTimeout(async () => {
      if (simId && status !== SIM_STATUSES.READY) {
        try {
          const snap = await updateRainfallSimulation(simId, {
            depthMm: depthMm(),
            durationHours: durationHours(),
            simulationPeriodHours: simulationPeriodHours(),
            distribution: distribution(),
            playbackSpeed: playbackMult,
            baseflowM3s: sourceBaseflow(),
            reachGeometry: getSceneReachGeometry(),
          });
          series = { samples: snap.series, meta: snap.meta };
          setStatus(snap.status, snap.phase);
          syncTimeline(snap);
          applyMetrics(snap.current, snap);
          drawChart(snap);
          persist(snap);
          await applyRiver(snap.current, snap);
          return;
        } catch (err) {
          console.warn("[rainfall-sim] update", err);
        }
      }
      series = previewSeries({
        depthMm: depthMm(),
        durationHours: durationHours(),
        simulationPeriodHours: simulationPeriodHours(),
        distribution: distribution(),
        baseflowM3s: sourceBaseflow(),
        reachGeometry: getSceneReachGeometry(),
      });
      drawChart(null);
      // Preview peak from THIS rainfall only — never leave a stale max from another run
      const pDs = series?.meta?.totals?.peakDeltaStageM;
      setMetric(
        "peakDs",
        pDs != null ? `${Number(pDs) >= 0 ? "+" : ""}${Number(pDs).toFixed(3)} m` : "—",
      );
      const s0 = series?.samples?.[0];
      applyMetrics(s0, {
        result: {
          current_stage_rise_m: s0?.deltaStageM ?? 0,
          maximum_stage_rise_m: pDs ?? 0,
          current_volume_m3: s0?.volumeM3 ?? null,
          additional_volume_m3: s0?.volumeExtraM3 ?? null,
          affected_length_km: s0?.affectedLengthKm ?? null,
        },
        meta: series?.meta,
      });
    }, 120);
  }

  depthInput.addEventListener("input", onParamsChanged);
  intensityInput.addEventListener("input", () => {
    const depth = Math.min(800, Math.max(0, Number(intensityInput.value) * durationHours()));
    depthInput.value = String(depth);
    onParamsChanged();
  });
  durInput.addEventListener("change", () => {
    if (simulationPeriodHours() < durationHours()) periodInput.value = String(durationHours());
    onParamsChanged();
  });
  periodInput.addEventListener("change", () => {
    if (durationHours() > simulationPeriodHours()) durInput.value = String(simulationPeriodHours());
    onParamsChanged();
  });
  distributionInput.addEventListener("change", onParamsChanged);
  upstreamInput.addEventListener("input", onParamsChanged);

  async function seekTo(tHours) {
    if (!simId) return;
    stopLoop();
    try {
      const snap = await seekRainfallSimulation(simId, tHours);
      series = { samples: snap.series, meta: snap.meta };
      setStatus(snap.status, snap.phase);
      applyMetrics(snap.current, snap);
      drawChart(snap);
      await applyRiver(snap.current, snap);
      persist(snap);
      scheduleFloodAreaSample();
      syncTimeline(snap);
    } catch (err) {
      console.warn("[rainfall-sim] seek", err);
    }
  }

  async function stepBy(direction) {
    if (!simId) return;
    stopLoop();
    try {
      const snap = await stepRainfallSimulation(simId, direction);
      series = { samples: snap.series, meta: snap.meta };
      setStatus(snap.status, snap.phase);
      applyMetrics(snap.current, snap);
      drawChart(snap);
      await applyRiver(snap.current, snap);
      persist(snap);
      scheduleFloodAreaSample();
      syncTimeline(snap);
    } catch (err) {
      console.warn("[rainfall-sim] timestep", err);
    }
  }

  timelineRange.addEventListener("input", () => void seekTo(Number(timelineRange.value)));
  panel.querySelectorAll("[data-threshold]").forEach((input) => {
    input.addEventListener("input", () => paintFloodStatus(state.coupledScenario || composeCoupled()));
  });
  timeline.addEventListener("click", (event) => {
    const button = event.target.closest("[data-timeline-step]");
    if (button) void stepBy(Number(button.getAttribute("data-timeline-step")));
  });

  const hooks = { onClose: null };

  function selectRainMode(id) {
    panel.querySelectorAll("[data-rain-sim]").forEach((b) => {
      b.classList.toggle("is-on", b.getAttribute("data-rain-sim") === id);
    });
  }

  panel.addEventListener("click", (e) => {
    const modeBtn = e.target.closest("[data-rain-sim]");
    if (modeBtn) {
      const mode = modeBtn.getAttribute("data-rain-sim");
      selectRainMode(mode);
      if (mode === "hydrology") document.querySelector("[data-hydrology-panel]")?.click();
      else if (mode === "hydrograph" || mode === "discharge") {
        document.querySelector(`[data-simulation="${mode}"]`)?.click();
      }
      return;
    }
    const btn = e.target.closest("[data-act],[data-chart],[data-speed]");
    if (!btn) return;
    const speed = btn.getAttribute("data-speed");
    if (speed != null) {
      void applySpeed(speed);
      return;
    }
    const chart = btn.getAttribute("data-chart");
    if (chart) {
      chartMode = chart;
      panel.querySelectorAll("[data-chart]").forEach((b) => b.classList.toggle("is-active", b === btn));
      drawChart(state.rainfallSim?.lastSnap || null);
      if (state.rainfallSim) state.rainfallSim.chartMode = chartMode;
      return;
    }
    const act = btn.getAttribute("data-act");
    if (act === "close") {
      hide();
      hooks.onClose?.();
      return;
    }
    if (act === "info") {
      const info = el('[data-el="info"]');
      info.hidden = !info.hidden;
      return;
    }
    if (act === "start") void onStart();
    if (act === "pause") void onPause();
    if (act === "resume") void onResume();
    if (act === "reset") void onReset();
  });

  function placeRelativeToFlood() {
    const flood = document.getElementById("flood-left-dock");
    if (flood && !flood.hidden && state.showFloodBar) {
      let bottom = flood.getBoundingClientRect().bottom;
      for (const child of flood.children) {
        if (child.hidden) continue;
        const r = child.getBoundingClientRect();
        if (r.height > 0) bottom = Math.max(bottom, r.bottom);
      }
      dock.style.top = `${Math.round(bottom + 10)}px`;
      dock.classList.add("is-below-flood");
    } else {
      dock.style.top = "";
      dock.classList.remove("is-below-flood");
    }
  }

  function show() {
    dock.hidden = false;
    state.showRainfallBar = true;
    root.classList.add("rainfall-sim-open");
    placeRelativeToFlood();
    syncLabels();
    syncSpeedButtons();
    panel.querySelectorAll("[data-chart]").forEach((b) => {
      b.classList.toggle("is-active", b.getAttribute("data-chart") === chartMode);
    });
    if (state.rainfallSim?.id) {
      simId = state.rainfallSim.id;
      status = state.rainfallSim.status || SIM_STATUSES.READY;
      phase = state.rainfallSim.phase || PHASE_STATUSES.READY;
      series = state.rainfallSim.series;
      playbackMult = state.rainfallSim.playbackMult || 1;
      if (state.rainfallSim.depthMm != null) depthInput.value = String(state.rainfallSim.depthMm);
      if (state.rainfallSim.durationHours != null) durInput.value = String(state.rainfallSim.durationHours);
      if (state.rainfallSim.simulationPeriodHours != null) {
        periodInput.value = String(state.rainfallSim.simulationPeriodHours);
      }
      if (state.rainfallSim.distribution) distributionInput.value = state.rainfallSim.distribution;
      if (state.rainfallSim.baseflowM3s != null) upstreamInput.value = String(state.rainfallSim.baseflowM3s);
      chartMode = state.rainfallSim.chartMode || "stage";
      panel.querySelectorAll("[data-chart]").forEach((b) => {
        b.classList.toggle("is-active", b.getAttribute("data-chart") === chartMode);
      });
      syncLabels();
      syncSpeedButtons();
      setStatus(status, phase);
      syncTimeline(state.rainfallSim.lastSnap);
      if (state.rainfallSim.lastSnap) {
        applyMetrics(state.rainfallSim.lastSnap.current, state.rainfallSim.lastSnap);
        drawChart(state.rainfallSim.lastSnap);
      } else drawChart(null);
      if (status === SIM_STATUSES.RUNNING && !raf) {
        raf = requestAnimationFrame(() => void tick());
      }
    } else {
      setStatus(SIM_STATUSES.READY, PHASE_STATUSES.READY);
      onParamsChanged();
    }
  }

  function hide() {
    dock.hidden = true;
    timeline.hidden = true;
    state.showRainfallBar = false;
    root.classList.remove("rainfall-sim-open");
  }

  function isOpen() {
    return !dock.hidden;
  }

  document.addEventListener("hydrology-panel-toggle", (e) => {
    const open = !!e.detail?.open;
    const current = panel.querySelector("[data-rain-sim].is-on")?.getAttribute("data-rain-sim");
    if (open) selectRainMode("hydrology");
    else if (current === "hydrology") selectRainMode("rainfall");
  });
  document.addEventListener("coupled-scenario-change", (e) => {
    paintView(e.detail);
    drawChart(state.rainfallSim?.lastSnap || null);
  });
  document.addEventListener("river-fill-tick", () => {
    paintView(state.coupledScenario || composeCoupled());
    drawChart(state.rainfallSim?.lastSnap || null);
  });
  document.addEventListener("coupled-scenario-full-reset", () => { void onReset(); });
  window.addEventListener("resize", placeRelativeToFlood);
  syncLabels();
  syncSpeedButtons();
  setStatus(SIM_STATUSES.READY, PHASE_STATUSES.READY);
  onParamsChanged();

  return {
    dock,
    panel,
    show,
    hide,
    isOpen,
    placeRelativeToFlood,
    set onClose(fn) {
      hooks.onClose = fn;
    },
  };
}
