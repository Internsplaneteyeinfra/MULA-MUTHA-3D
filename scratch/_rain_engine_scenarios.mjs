// Acceptance scenarios for the rainfall–discharge–hydraulic engine (no browser).
// node scratch/_rain_engine_scenarios.mjs
import { buildRainfallResponseSeries } from "../src/services/rainfallSimulation/engine.js";
const LOW = 15, HIGH = 400, REF = 15;
const cases = [
  ["1. 36 mm / 6 h, low upstream", 36, 6, LOW],
  ["2. 100 mm / 12 h, low upstream", 100, 12, LOW],
  ["3. 200 mm / 24 h, high upstream", 200, 24, HIGH],
  ["4. 500 mm / 48 h, high upstream", 500, 48, HIGH],
  ["5. 0 mm, high upstream", 0, 6, HIGH],
  ["6. 120 mm / 2 h (rain ends while rising)", 120, 2, LOW],
  ["7. 150 mm / 6 h (stop → recession)", 150, 6, LOW],
];
const f = (v, d = 2) => (v == null ? "—" : Number(v).toFixed(d));
for (const [name, depth, dur, up] of cases) {
  const t0 = performance.now();
  const r = buildRainfallResponseSeries({ depthMm: depth, durationHours: dur, baseflowM3s: up, referenceQM3s: REF, baselineWseM: 560 });
  const ms = performance.now() - t0;
  const s = r.samples, T = r.meta.totals, A = r.meta.assumptions;
  const at = (h) => s[Math.min(s.length - 1, Math.round(h * 60))];
  const firstRain = s.find((x) => x.rainMmHr > 0);
  const firstRise = s.find((x) => x.deltaStageM > 0.0005);
  const firstRunoff = s.find((x) => x.qDirect_m3s > 0.001);
  const rainSum = s.reduce((a, x) => a + x.rainfallMm, 0);
  console.log(`\n${name}  (${s.length} steps, ${ms.toFixed(0)} ms)`);
  console.log(`  rain: first at ${f(firstRain?.tHours * 60, 0)} min, total ${f(rainSum, 3)} mm (target ${depth}), intensity ${f(r.meta.input.intensityMmHr)} mm/h, Ia ${f(A.initialAbstractionMm, 1)} mm`);
  console.log(`  t=1min: rain ${f(s[1]?.cumRainMm, 3)} mm, channel-rain Q ${f(s[1]?.qChannelRain_m3s, 3)}, rise ${f(s[1]?.deltaStageM * 1000, 2)} mm | first catchment runoff ${firstRunoff ? f(firstRunoff.tHours, 2) + " h" : "none"} | first 0.5 mm rise ${firstRise ? f(firstRise.tHours * 60, 0) + " min" : "none"}`);
  console.log(`  pre-event: Q ${up} m³/s, rise vs live ${f(s[0].riseVsReferenceM, 3)} m, WSE ${f(s[0].waterSurfaceElevationM, 3)} m`);
  console.log(`  peak Q ${f(T.peakQm3s, 1)} m³/s @ ${f(T.peakQTimeHours, 2)} h | peak rise ${f(T.peakDeltaStageM, 3)} m @ ${f(T.timeToPeakHours, 2)} h (rain ends ${dur} h${T.timeToPeakHours > dur ? " → peak AFTER rain" : ""})`);
  console.log(`  at rain end: rise ${f(at(dur).deltaStageM, 3)} m, Qin ${f(at(dur).inflowQ_m3s, 1)}, Qout ${f(at(dur).Q_m3s, 1)}`);
  console.log(`  recovery ${T.recoveryHours != null ? f(T.recoveryHours, 2) + " h (recession " + f(T.recessionHours, 2) + " h)" : T.recoveryBeyondHorizon ? "beyond simulation period" : "no measurable rise"} | run ${f(T.totalHours, 1)} h`);
  console.log(`  volumes: rain ${f(T.rainfallVolumeM3 / 1e6, 3)} Mm³, effective ${f(T.effectiveRainfallMm, 2)} mm, runoff into river ${f(T.runoffVolumeM3 / 1e6, 3)} Mm³ vs excess ${f(T.excessVolumeM3 / 1e6, 3)} Mm³ | mass residual ${f(T.validation.massResidualM3, 3)} m³`);
  // monotonic during rise? any fixed jumps?
  let maxJump = 0; for (let i = 1; i < s.length; i++) maxJump = Math.max(maxJump, Math.abs(s[i].deltaStageM - s[i - 1].deltaStageM));
  console.log(`  largest 1-min level change ${f(maxJump * 1000, 2)} mm`);
}
