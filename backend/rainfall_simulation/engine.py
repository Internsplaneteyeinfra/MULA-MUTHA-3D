"""SCS-CN + triangular UH → Manning stage (ASSUMED parameters). Mirrors JS engine."""
from __future__ import annotations

import math
from datetime import datetime
from typing import Any

# ASSUMED twin-corridor contributing area (not full upper basin).
CATCHMENT_AREA_KM2 = 150.0
CURVE_NUMBER = 70.0
MAX_EVENT_HOURS = 168.0
MAX_SIM_HORIZON_HOURS = 192.0
LAG_TIME_HOURS = 2.0
BASEFLOW_DRY = 15.0
BASEFLOW_MONSOON = 35.0
MANNING_N = 0.035
BED_SLOPE = 0.0008
REF_WIDTH_M = 55.0
BASELINE_DEPTH_M = 1.72
VERTICAL_DATUM = "scene relative · hydraulic depth vs baseline 1.72 m"


def _clamp(n: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, n))


def _default_baseflow() -> float:
    m = datetime.now().month
    return BASEFLOW_MONSOON if 6 <= m <= 10 else BASEFLOW_DRY


def normalize_input(raw: dict[str, Any]) -> dict[str, Any]:
    depth = _clamp(float(raw.get("depthMm", raw.get("depth_mm", 0)) or 0), 0, 800)
    duration = _clamp(float(raw.get("durationHours", raw.get("duration_hours", 1)) or 1), 1, MAX_EVENT_HOURS)
    period_raw = raw.get("simulationPeriodHours", raw.get("simulation_period_hours"))
    period = max(
        duration,
        _clamp(float(period_raw or duration), 1, MAX_EVENT_HOURS),
    )
    bf = raw.get("baseflowM3s", raw.get("baseflow_m3s"))
    baseflow = _clamp(float(bf), 0, 3000) if bf is not None and math.isfinite(float(bf)) else None
    dt = _clamp(float(raw.get("dtHours", raw.get("dt_hours", 0.25)) or 0.25), 0.1, 1)
    rec = raw.get("recessionHours", raw.get("recession_hours"))
    # None → JS/Python engine chooses UH-based post-rain horizon (not a fixed 8–10 h).
    recession = _clamp(float(rec), 1, 24) if rec is not None else None
    speed = _clamp(float(raw.get("playbackSpeed", raw.get("playback_speed", 1)) or 1), 0.1, 120)
    distributions = {"uniform", "front-loaded", "center-peaked", "back-loaded", "intermittent"}
    distribution = raw.get("distribution", "uniform")
    return {
        "depthMm": depth,
        "durationHours": duration,
        "simulationPeriodHours": period,
        "distribution": distribution if distribution in distributions else "uniform",
        "baseflowM3s": baseflow,
        "dtHours": dt,
        "recessionHours": recession,
        "playbackSpeed": speed,
    }


def _storage_mm(cn: float) -> float:
    return 25400.0 / max(1.0, cn) - 254.0


def _scs_excess(P: float, Ia: float, S: float) -> float:
    if P <= Ia:
        return 0.0
    return ((P - Ia) ** 2) / (P - Ia + S)


def _manning_depth(Q: float) -> float:
    q = max(0.05, float(Q))
    h = 1.0
    for _ in range(12):
        w = REF_WIDTH_M
        A = w * h
        P = w + 2 * h
        R = A / max(P, 1e-3)
        Qcalc = (1.0 / MANNING_N) * A * (R ** (2.0 / 3.0)) * math.sqrt(BED_SLOPE)
        err = Qcalc - q
        dQdh = (1.0 / MANNING_N) * math.sqrt(BED_SLOPE) * (
            (R ** (2.0 / 3.0)) * w
            + A * (2.0 / 3.0) * (R ** (-1.0 / 3.0)) * ((w * P - A * 2) / (P * P))
        )
        h = max(0.15, h - err / max(dQdh, 1e-3))
    return h


def _triangular_uh(dt: float) -> list[float]:
    Tp = dt / 2.0 + LAG_TIME_HOURS
    Tb = 2.67 * Tp
    qp = (0.208 * CATCHMENT_AREA_KM2) / max(0.25, Tp)
    n = max(3, int(math.ceil(Tb / dt)) + 1)
    u = [0.0] * n
    for i in range(n):
        t = i * dt
        if t <= Tp:
            u[i] = qp * (t / Tp)
        elif t <= Tb:
            u[i] = qp * (Tb - t) / (Tb - Tp)
    return u


def _convolve(excess: list[float], uh: list[float]) -> list[float]:
    out = [0.0] * len(excess)
    for i, pe in enumerate(excess):
        if pe <= 0:
            continue
        for j, uj in enumerate(uh):
            k = i + j
            if k >= len(out):
                break
            out[k] += pe * uj
    return out


def _rainfall_pulses(cfg: dict[str, Any], dt: float) -> list[float]:
    count = int(math.ceil(cfg["durationHours"] / dt))
    weighted: list[tuple[int, float]] = []
    total_weight = 0.0
    for i in range(count):
        start = i * dt
        interval = min(dt, cfg["durationHours"] - start)
        position = (start + interval / 2.0) / cfg["durationHours"]
        profile = 1.0
        if cfg["distribution"] == "front-loaded":
            profile = 2.0 * (1.0 - position)
        elif cfg["distribution"] == "back-loaded":
            profile = 2.0 * position
        elif cfg["distribution"] == "center-peaked":
            profile = 2.0 * (1.0 - abs(2.0 * position - 1.0))
        elif cfg["distribution"] == "intermittent":
            # Three equal bursts with dry spells (renormalised to the total depth below).
            profile = 1.0 if int(position * 6) % 2 == 0 else 0.0
        weight = max(0.0, profile) * interval
        weighted.append((i, weight))
        total_weight += weight
    pulses = [0.0] * count
    if total_weight > 0:
        for i, weight in weighted:
            pulses[i] = cfg["depthMm"] * weight / total_weight
    return pulses


def build_rainfall_response_series(raw: dict[str, Any]) -> dict[str, Any]:
    cfg = normalize_input(raw)
    intensity = cfg["depthMm"] / cfg["durationHours"] if cfg["durationHours"] > 0 else 0.0
    baseflow = cfg["baseflowM3s"] if cfg["baseflowM3s"] is not None else _default_baseflow()
    S = _storage_mm(CURVE_NUMBER)
    Ia = 0.2 * S
    dt = cfg["dtHours"]
    storm_end = cfg["durationHours"]
    uh_probe = _triangular_uh(dt)
    uh_base = (len(uh_probe) - 1) * dt
    Tp = dt / 2.0 + LAG_TIME_HOURS
    auto_post = min(MAX_SIM_HORIZON_HOURS - storm_end, max(uh_base + LAG_TIME_HOURS * 0.25, Tp * 2.67))
    post_cap = (
        min(float(cfg["recessionHours"]), MAX_SIM_HORIZON_HOURS - storm_end)
        if cfg["recessionHours"] is not None
        else max(1.0, auto_post)
    )
    response_end = storm_end + max(0.5, post_cap)
    sim_end = min(MAX_SIM_HORIZON_HOURS, max(cfg["simulationPeriodHours"], response_end))
    n_steps = max(2, int(math.ceil(sim_end / dt)) + 1)
    rain_pulses = _rainfall_pulses(cfg, dt)

    excess_mm: list[float] = []
    cum_p = 0.0
    cum_pe = 0.0
    for i in range(n_steps):
        p_pulse = rain_pulses[i] if i < len(rain_pulses) else 0.0
        cum_p += p_pulse
        pe_cum = _scs_excess(cum_p, Ia, S)
        pe_pulse = max(0.0, pe_cum - cum_pe)
        cum_pe = pe_cum
        excess_mm.append(pe_pulse)

    uh = _triangular_uh(dt)
    q_direct = _convolve(excess_mm, uh)
    h0 = _manning_depth(baseflow)

    peak_q = baseflow
    peak_idx = 0
    peak_direct = 0.0
    for i, lateral in enumerate(q_direct):
        q = baseflow + max(0.0, lateral)
        if q > peak_q:
            peak_q = q
            peak_idx = i
            peak_direct = max(0.0, lateral)
    stabilized = False
    if peak_direct < 1e-6:
        stabilize_idx = min(n_steps - 1, int(math.ceil(storm_end / dt)) + 1)
        stabilized = True
    else:
        threshold = max(1e-4, peak_direct * 0.02)
        hold = 0
        stabilize_idx = n_steps - 1
        for i in range(peak_idx, n_steps):
            if i * dt < storm_end + uh_base:
                hold = 0
                continue
            if max(0.0, q_direct[i]) <= threshold:
                hold += 1
                if hold >= 3:
                    stabilize_idx = i
                    stabilized = True
                    break
            else:
                hold = 0
    period_end_idx = int(math.ceil(cfg["simulationPeriodHours"] / dt))
    end_idx = min(n_steps - 1, max(stabilize_idx, period_end_idx)) if stabilized else n_steps - 1
    max_horizon_reached = not stabilized and sim_end >= MAX_SIM_HORIZON_HOURS - 1e-6

    samples = []
    cum_rain = 0.0
    cum_excess = 0.0
    for i in range(end_idx + 1):
        t = i * dt
        raining = t < storm_end - 1e-9
        rain_pulse = rain_pulses[i] if i < len(rain_pulses) else 0.0
        cum_rain += rain_pulse
        cum_excess += excess_mm[i]
        lateral = max(0.0, q_direct[i] if i < len(q_direct) else 0.0)
        Q = baseflow + lateral
        h = _manning_depth(Q)
        d_stage = h - h0
        A = REF_WIDTH_M * max(0.15, h)
        V = Q / max(A, 1e-3)
        vol = A * 16800.0
        samples.append(
            {
                "tHours": round(t, 3),
                "rainfallMm": round(rain_pulse, 5),
                "rainMmHr": round(rain_pulse / dt, 4) if raining else 0.0,
                "excessMmHr": round((excess_mm[i] / dt), 4),
                "cumRainMm": round(min(cum_rain, cfg["depthMm"]), 4),
                "cumExcessMm": round(cum_excess, 4),
                "upstreamDischargeM3s": round(baseflow, 3),
                "lateralInflowM3s": round(lateral, 3),
                "Q_m3s": round(Q, 3),
                "deltaStageM": round(d_stage, 4),
                "stageM": round(BASELINE_DEPTH_M + d_stage, 4),
                "waterSurfaceElevationM": round(BASELINE_DEPTH_M + d_stage, 4),
                "waterDepthM": round(h, 4),
                "velocityMs": round(V, 3),
                "wettedAreaM2": round(A, 2),
                "volumeM3": round(vol, 0),
                "floodedAreaKm2": None,
                "floodVolumeM3": None,
                "time_hours": round(t, 3),
                "rainfall_mm": round(rain_pulse, 5),
                "rainfall_intensity_mm_hr": round(rain_pulse / dt, 4) if raining else 0.0,
                "upstream_discharge_m3s": round(baseflow, 3),
                "lateral_inflow_m3s": round(lateral, 3),
                "river_discharge_m3s": round(Q, 3),
                "water_surface_elevation_m": round(BASELINE_DEPTH_M + d_stage, 4),
                "water_depth_m": round(h, 4),
                "flow_velocity_ms": round(V, 3),
                "flooded_area_km2": None,
                "flood_volume_m3": None,
                "affected_length_km": None,
            }
        )
    total_excess = samples[-1]["cumExcessMm"]
    return {
        "meta": {
            "model": "Scenario estimate: SCS-CN excess + triangular unit hydrograph + quasi-steady Manning depth",
            "dataSources": [
                "FABDEM terrain for scene inundation only",
                "No verified catchment or hydraulic calibration dataset found",
            ],
            "spatialResolution": "Lumped catchment runoff; scene flood spread uses the existing sampled DTM grid",
            "calibrationStatus": "UNCALIBRATED SCENARIO",
            "provenance": "Modelled scenario; not live or engineering-verified",
            "assumptions": {
                "catchmentAreaKm2": CATCHMENT_AREA_KM2,
                "curveNumber": CURVE_NUMBER,
                "lagHours": LAG_TIME_HOURS,
                "manningN": MANNING_N,
                "bedSlope": BED_SLOPE,
                "distribution": cfg["distribution"],
                "verticalDatum": VERTICAL_DATUM,
                "baselineDepthM": BASELINE_DEPTH_M,
                "maxSimHorizonHours": MAX_SIM_HORIZON_HOURS,
                "timestepHours": dt,
                "note": "Scenario assumptions only; stage is quasi-steady Manning depth, not an unsteady hydraulic routing solution.",
            },
            "input": {
                "depthMm": cfg["depthMm"],
                "durationHours": cfg["durationHours"],
                "simulationPeriodHours": cfg["simulationPeriodHours"],
                "intensityMmHr": round(intensity, 4),
                "distribution": cfg["distribution"],
                "baseflowM3s": round(baseflow, 3),
                "dtHours": dt,
                "recessionHours": cfg["recessionHours"],
            },
            "totals": {
                "rainfallMm": cfg["depthMm"],
                "effectiveRainfallMm": round(total_excess, 3),
                "peakQm3s": round(peak_q, 3),
                "peakDeltaStageM": samples[peak_idx]["deltaStageM"],
                "peakStageM": samples[peak_idx]["stageM"],
                "timeToPeakHours": samples[peak_idx]["tHours"],
                "runoffVolumeM3": round(total_excess / 1000.0 * CATCHMENT_AREA_KM2 * 1_000_000, 0),
                "totalHours": samples[-1]["tHours"],
                "rainfallMassConsistent": abs(sum(rain_pulses) - cfg["depthMm"]) < 1e-6,
                "responseHours": round(max(0.0, samples[-1]["tHours"] - storm_end), 3),
                "uhBaseHours": round(uh_base, 3),
                "stabilized": stabilized,
                "stabilizeTimeHours": round(stabilize_idx * dt, 3) if stabilized else None,
                "maxHorizonReached": max_horizon_reached,
                "scsZeroExcess": total_excess < 1e-6,
            },
        },
        "samples": samples,
        "peak": samples[peak_idx],
        "input": cfg,
    }


def sample_at_time(samples: list[dict], t: float) -> dict:
    """Latest model timestep at or before t — no invented intermediate values."""
    if not samples:
        return {}
    if t <= samples[0]["tHours"]:
        return dict(samples[0])
    if t >= samples[-1]["tHours"]:
        return dict(samples[-1])
    chosen = samples[0]
    for s in samples:
        if s["tHours"] <= t:
            chosen = s
        else:
            break
    return dict(chosen)
