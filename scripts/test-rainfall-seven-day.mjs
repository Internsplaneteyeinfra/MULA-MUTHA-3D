/**
 * Regression checks for extended rainfall inputs, runoff mass, and playback.
 * Run: node scripts/test-rainfall-seven-day.mjs
 */
import assert from "node:assert/strict";
import { buildRainfallResponseSeries, sampleAtTime } from "../src/services/rainfallSimulation/engine.js";
import {
  startSimulation,
  pauseSimulation,
  seekSimulation,
  stepSimulation,
  resetSimulation,
  _clearAll,
} from "../src/services/rainfallSimulation/simulationManager.js";

const cases = [
  { name: "A", depthMm: 0, durationHours: 1, baseflowM3s: 25 },
  { name: "B", depthMm: 50, durationHours: 6, baseflowM3s: 25 },
  { name: "C", depthMm: 200, durationHours: 24, distribution: "center-peaked", baseflowM3s: 25 },
  { name: "D", depthMm: 500, durationHours: 48, distribution: "back-loaded", baseflowM3s: 25 },
  { name: "E", depthMm: 800, durationHours: 168, distribution: "front-loaded", baseflowM3s: 25 },
  { name: "F", depthMm: 0, durationHours: 6, baseflowM3s: 3000 },
];

for (const scenario of cases) {
  const { meta, samples } = buildRainfallResponseSeries(scenario);
  const end = samples.at(-1);
  const atRainEnd = sampleAtTime(samples, scenario.durationHours);
  assert.equal(meta.totals.rainfallMm, scenario.depthMm, `scenario ${scenario.name}: configured rain`);
  assert.ok(Math.abs(atRainEnd.cumRainMm - scenario.depthMm) < 0.01, `scenario ${scenario.name}: rain mass`);
  assert.ok(end.tHours > scenario.durationHours, `scenario ${scenario.name}: retains response after rain`);
  for (const sample of samples) {
    assert.ok(sample.Q_m3s >= 0, `scenario ${scenario.name}: nonnegative river discharge`);
    assert.ok(
      Math.abs(sample.Q_m3s - sample.upstreamDischargeM3s - sample.lateralInflowM3s) < 0.002,
      `scenario ${scenario.name}: upstream plus lateral discharge counted once`,
    );
  }
  if (scenario.depthMm > 0) {
    const dt = meta.input.dtHours;
    const routedVolume = samples.reduce((sum, sample) => sum + sample.lateralInflowM3s * dt * 3600, 0);
    const runoffVolume = meta.totals.runoffVolumeM3;
    assert.ok(Math.abs(routedVolume - runoffVolume) / runoffVolume < 0.015, `scenario ${scenario.name}: routed runoff mass`);
  } else {
    assert.ok(samples.every((sample) => sample.lateralInflowM3s === 0), `scenario ${scenario.name}: no rain means no lateral runoff`);
  }
  if (scenario.name === "F") {
    assert.ok(meta.totals.peakQm3s >= 3000, "scenario F: upstream discharge reaches 3000 m³/s");
  }
}

const front = buildRainfallResponseSeries({ depthMm: 60, durationHours: 6, distribution: "front-loaded" }).samples;
const back = buildRainfallResponseSeries({ depthMm: 60, durationHours: 6, distribution: "back-loaded" }).samples;
const lastRainStep = Math.ceil(6 / 0.25) - 1;
assert.ok(front[0].rainMmHr > front[lastRainStep].rainMmHr, "front-loaded profile varies in the expected direction");
assert.ok(back[0].rainMmHr < back[lastRainStep].rainMmHr, "back-loaded profile varies in the expected direction");
for (const hours of [1, 6, 12, 24, 48, 72, 168]) {
  const period = buildRainfallResponseSeries({
    depthMm: 0,
    durationHours: 1,
    simulationPeriodHours: hours,
  });
  assert.ok(period.meta.totals.totalHours >= hours, `${hours}h playback period is supported`);
}

_clearAll();
const started = startSimulation({ depthMm: 50, durationHours: 6, baseflowM3s: 120, playbackSpeed: 1 });
assert.ok(started.simulation_started_at, "simulation start timestamp is available");
assert.ok(started.series.every((sample) => sample.timestamp), "series samples have timestamps");
pauseSimulation(started.simulation_id);
const sought = seekSimulation(started.simulation_id, 0.5);
assert.equal(sought.status, "PAUSED", "scrubbing pauses playback");
assert.equal(sought.elapsed_hours, 0.5, "timeline seek selects requested model time");
const stepped = stepSimulation(started.simulation_id, 1);
assert.equal(stepped.elapsed_hours, 0.75, "next timestep advances by the fixed model timestep");
const reset = resetSimulation(started.simulation_id);
assert.equal(reset.elapsed_hours, 0, "reset returns to the initial timestep");

console.log("PASS: scenarios A-F, rainfall/runoff mass, hyetographs, timeline seek/step/reset");
