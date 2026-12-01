/**
 * "The making of a living river digital twin" — a real-time construction sequence over the
 * real Mula–Mutha scene (≈46 s):
 *   0–5   aerial river + RIVER.EYE title          19–26 bridges build from the piers up
 *   5–13  buildings rise from the ground          26–32 river activates (bathymetry, chainage)
 *   13–19 trees grow, trunk first                 32–39 pollution detection (live JalNetra data)
 *                                                 39–46 overview + tagline
 *
 * Construction is a shader cut, not new geometry: every building / tree / bridge material gets a
 * world-space build height measured from the local ground (DTM texture). Fragments above it are
 * discarded and a thin cyan line glows at the cut, so objects grow upward from their own ground.
 * The build wave spreads outward from the Hadapsar bridge (CH 8+790).
 */
import * as THREE from "three";
import { lonLatToLocal } from "../geo/geoReference.js";
import { SURFACE_Y } from "./river.js";

const DURATION_S = 46;
const ORIGIN_CH_M = 8790; // Hadapsar bridge
const WAVE_SPEED = 420; // scene m per second the build front travels
const CATEGORIES = {
  buildings: { start: 5, dur: 4.2, height: 90, band: 1.6 },
  trees: { start: 13, dur: 3.2, height: 40, band: 0.9 },
  bridges: { start: 19, dur: 5.5, height: 40, band: 1.1 },
};

const shared = {
  uBuildOn: { value: 0 },
  uBuildT: { value: 0 },
  uBuildOrigin: { value: new THREE.Vector2() },
  uBuildSpeed: { value: WAVE_SPEED },
  uGroundTex: { value: null },
  uGroundMin: { value: new THREE.Vector2() },
  uGroundSize: { value: new THREE.Vector2(1, 1) },
};
const catUniforms = Object.fromEntries(
  Object.entries(CATEGORIES).map(([k, c]) => [
    k,
    {
      uCatStart: { value: c.start },
      uCatDur: { value: c.dur },
      uCatHeight: { value: c.height },
      uCatBand: { value: c.band },
    },
  ]),
);

const VERT_DECL = "varying vec3 vBuildW;\n";
const FRAG_DECL = `varying vec3 vBuildW;
uniform float uBuildOn; uniform float uBuildT; uniform vec2 uBuildOrigin; uniform float uBuildSpeed;
uniform sampler2D uGroundTex; uniform vec2 uGroundMin; uniform vec2 uGroundSize;
uniform float uCatStart; uniform float uCatDur; uniform float uCatHeight; uniform float uCatBand;
`;
const VERT_BODY = `
  vec4 bwPos = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    bwPos = instanceMatrix * bwPos;
  #endif
  vBuildW = ( modelMatrix * bwPos ).xyz;
`;
const FRAG_CUT = `
  float buildGlow = 0.0;
  if ( uBuildOn > 0.5 ) {
    float bd = distance( vBuildW.xz, uBuildOrigin );
    float bp = clamp( ( uBuildT - uCatStart - bd / uBuildSpeed ) / uCatDur, 0.0, 1.0 );
    bp = bp * bp * ( 3.0 - 2.0 * bp );
    vec2 guv = clamp( ( vBuildW.xz - uGroundMin ) / uGroundSize, 0.0, 1.0 );
    float ground = texture2D( uGroundTex, guv ).r;
    float cutY = ground - 1.0 + bp * ( uCatHeight + 1.0 );
    if ( bp < 0.999 && vBuildW.y > cutY ) discard;
    buildGlow = ( bp < 0.999 ) ? 1.0 - smoothstep( 0.0, uCatBand, cutY - vBuildW.y ) : 0.0;
  }
`;
const FRAG_GLOW = `
  gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3( 0.32, 0.92, 1.0 ), buildGlow * 0.9 );
`;

/** Inject the build cut into one material (keeps any existing onBeforeCompile). */
function injectMaterial(mat, category) {
  if (!mat || mat.userData?.buildInjected || mat.isSpriteMaterial || mat.isLineBasicMaterial) return;
  mat.userData.buildInjected = category;
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev?.call(mat, shader, renderer);
    const vs = shader.vertexShader;
    const fs = shader.fragmentShader;
    if (!vs.includes("#include <project_vertex>") || !fs.includes("#include <clipping_planes_fragment>")) return;
    Object.assign(shader.uniforms, shared, catUniforms[category]);
    shader.vertexShader = VERT_DECL + vs.replace("#include <project_vertex>", `#include <project_vertex>${VERT_BODY}`);
    let f = FRAG_DECL + fs.replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>${FRAG_CUT}`);
    f = f.includes("#include <dithering_fragment>")
      ? f.replace("#include <dithering_fragment>", `#include <dithering_fragment>${FRAG_GLOW}`)
      : f.replace(/}\s*$/, `${FRAG_GLOW}}`);
    shader.fragmentShader = f;
  };
  mat.customProgramCacheKey = () => `${prevKey ? prevKey() : ""}|build:${category}`;
  mat.needsUpdate = true;
}

function injectObject(obj, category) {
  obj?.traverse?.((o) => {
    if (!o.isMesh && !o.isInstancedMesh) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) injectMaterial(m, category);
  });
}

/** Ground height grid (scene Y) over the scene so every object grows from its own ground. */
function buildGroundTexture(dataset, bounds) {
  const N = 256;
  const data = new Float32Array(N * N);
  const sx = (bounds.max.x - bounds.min.x) / (N - 1);
  const sz = (bounds.max.z - bounds.min.z) / (N - 1);
  const sample = dataset?.dtm?.sampleSceneXY;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const y = sample?.(bounds.min.x + i * sx, bounds.min.z + j * sz);
      data[j * N + i] = Number.isFinite(y) ? y : SURFACE_Y;
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.FloatType);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function stationAt(stations, meters) {
  let best = stations[0];
  for (const s of stations) if (Math.abs((s.along ?? 0) - meters) < Math.abs((best.along ?? 0) - meters)) best = s;
  return best;
}

const CSS = `
.build-seq { position: fixed; inset: 0; z-index: 9000; pointer-events: none; font-family: var(--font-ui, system-ui, sans-serif); color: #e8f7fb; }
.build-seq__title { position: absolute; left: 50%; top: 14%; transform: translateX(-50%); text-align: center; transition: opacity 1.2s ease, transform 1.2s ease; }
.build-seq__title small { display: block; font-size: 13px; letter-spacing: .38em; color: #8fe3f2; margin-bottom: 6px; }
.build-seq__title b { display: block; font-size: 64px; letter-spacing: .16em; font-weight: 800; text-shadow: 0 0 28px rgba(64, 220, 245, .55); }
.build-seq__title b i { font-style: normal; color: #38d6f5; }
.build-seq__title em { display: block; margin-top: 10px; font-style: normal; font-size: 15px; letter-spacing: .14em; color: #cdeef5; opacity: 0; transition: opacity 1.4s ease; }
.build-seq__title.is-final em { opacity: 1; }
.build-seq__title.is-final b { font-size: 76px; }
.build-seq__cap { position: absolute; left: 50%; bottom: 9%; transform: translateX(-50%); padding: 8px 18px; border-radius: 999px; background: rgba(4, 22, 32, .72); border: 1px solid rgba(110, 220, 240, .35); font-size: 13px; letter-spacing: .2em; text-transform: uppercase; transition: opacity .6s ease; }
.build-seq__panel { position: absolute; right: 4%; top: 22%; width: 300px; padding: 14px 16px; border-radius: 14px; background: rgba(4, 22, 32, .82); border: 1px solid rgba(110, 220, 240, .4); box-shadow: 0 12px 40px rgba(0,0,0,.4); opacity: 0; transform: translateX(24px); transition: opacity .6s ease, transform .6s ease; }
.build-seq__panel.is-on { opacity: 1; transform: none; }
.build-seq__panel h4 { margin: 0 0 4px; font-size: 11px; letter-spacing: .22em; color: #8fe3f2; }
.build-seq__panel p { margin: 0 0 10px; font-size: 11px; color: #9fc3cd; }
.build-seq__row { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; margin: 7px 0; font-size: 12px; opacity: 0; transition: opacity .4s ease; }
.build-seq__row.is-on { opacity: 1; }
.build-seq__row b { color: #fff; }
.build-seq__row span.bar { grid-column: 1 / -1; height: 3px; border-radius: 9px; background: rgba(140, 220, 240, .15); overflow: hidden; }
.build-seq__row span.bar i { display: block; height: 100%; width: 0; background: linear-gradient(90deg, #2bc6d8, #f59e0b); transition: width 1.1s ease; }
.build-seq__row.is-on span.bar i { width: 100%; }
.build-seq svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.build-seq__link { stroke: #38d6f5; stroke-width: 1.6; fill: none; stroke-dasharray: 6 10; animation: build-seq-flow .6s linear infinite; opacity: .85; }
.build-seq__lock { stroke: #f97316; stroke-width: 2; fill: none; }
.build-seq__ctl { position: absolute; right: 24px; bottom: 24px; display: flex; gap: 8px; pointer-events: auto; }
.build-seq__skip, .build-seq__replay { pointer-events: auto; padding: 7px 14px; border-radius: 999px; border: 1px solid rgba(140, 220, 240, .45); background: rgba(4, 22, 32, .7); color: #d7f3fb; font-size: 12px; cursor: pointer; }
@keyframes build-seq-flow { to { stroke-dashoffset: -32; } }
`;

/**
 * @param {{ scene: THREE.Scene, cam: object, dataset: object, terrainMesh: THREE.Object3D,
 *   groups: { buildings: () => THREE.Object3D[], trees: () => THREE.Object3D[], bridges: () => THREE.Object3D[] },
 *   api: () => object }} ctx
 */
export function createBuildSequence(ctx) {
  let running = null;
  let groundReady = false;

  function prepareGround() {
    if (groundReady) return;
    const box = new THREE.Box3().setFromObject(ctx.terrainMesh);
    if (box.isEmpty()) {
      const st = ctx.dataset?.corridor?.stations || [];
      for (const s of st) box.expandByPoint(new THREE.Vector3(s.x, 0, s.z));
      box.expandByScalar(3000);
    }
    shared.uGroundTex.value = buildGroundTexture(ctx.dataset, box);
    shared.uGroundMin.value.set(box.min.x, box.min.z);
    shared.uGroundSize.value.set(box.max.x - box.min.x, box.max.z - box.min.z);
    groundReady = true;
  }

  function injectAll() {
    for (const [cat, get] of Object.entries(ctx.groups)) for (const g of get()) injectObject(g, cat);
  }

  function stop() {
    if (!running) return;
    running.cancelled = true;
    shared.uBuildOn.value = 0;
    running.cleanup();
    running = null;
  }

  /** @param {{ from?: number }} [opts]  start at this story second (testing / chapter jump) */
  async function play(opts = {}) {
    if (running) return;
    const api = ctx.api();
    const stations = ctx.dataset?.corridor?.stations || [];
    if (!stations.length) return;
    prepareGround();
    injectAll();

    const origin = stationAt(stations, ORIGIN_CH_M);
    shared.uBuildOrigin.value.set(origin.x, origin.z);
    shared.uBuildT.value = 0;
    shared.uBuildOn.value = 1;

    // ── overlay ──
    if (!document.getElementById("build-seq-css")) {
      const st = document.createElement("style");
      st.id = "build-seq-css";
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    const ov = document.createElement("div");
    ov.className = "build-seq";
    ov.innerHTML = `
      <svg aria-hidden="true"><g class="build-seq__links"></g></svg>
      <div class="build-seq__title"><small>PLANET.EYE AI</small><b>RIVER<i>.EYE</i></b>
        <em>SEE THE RIVER. UNDERSTAND THE FLOW. PROTECT THE FUTURE.</em></div>
      <div class="build-seq__cap">Mula–Mutha River · Pune</div>
      <aside class="build-seq__panel"><h4>WATER-QUALITY DETECTION</h4><p class="build-seq__src"></p><div class="build-seq__rows"></div></aside>
      <div class="build-seq__ctl"><button type="button" class="build-seq__replay">↺ Replay</button><button type="button" class="build-seq__skip">Skip ▸</button></div>`;
    document.body.appendChild(ov);
    const titleEl = ov.querySelector(".build-seq__title");
    const capEl = ov.querySelector(".build-seq__cap");
    const panelEl = ov.querySelector(".build-seq__panel");
    const linksEl = ov.querySelector(".build-seq__links");
    ov.querySelector(".build-seq__skip").addEventListener("click", stop);
    ov.querySelector(".build-seq__replay").addEventListener("click", replay);

    // Hide the GIS HUD + labels while building.
    // Opacity (not visibility): HUD panels set their own `visibility: visible`, which would
    // override a hidden parent.
    const uiRoot = document.getElementById("ui-root");
    if (uiRoot) {
      uiRoot.style.transition = "opacity .6s ease";
      uiRoot.style.opacity = "0";
      uiRoot.style.pointerEvents = "none";
    }
    const controls = ctx.cam?.controls;
    const prevControls = controls?.enabled ?? true;
    if (controls) controls.enabled = false;

    const run = { cancelled: false, hotspot: null };
    running = run;

    // ── camera choreography ──
    const at = (m, side, up, back) => {
      const s = stationAt(stations, m);
      const dir = new THREE.Vector3((s.leftX ?? s.x) - s.x, 0, (s.leftZ ?? s.z) - s.z);
      if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
      dir.normalize();
      const flow = new THREE.Vector3(s.flowX ?? 1, 0, s.flowZ ?? 0).normalize();
      return new THREE.Vector3(s.x + dir.x * side - flow.x * back, SURFACE_Y + up, s.z + dir.z * side - flow.z * back);
    };
    const look = (m, up = 0) => {
      const s = stationAt(stations, m);
      return new THREE.Vector3(s.x, SURFACE_Y + up, s.z);
    };
    const fly = (p, l, dur) => api.startGarbageFlight?.(p, l, { dur, fov: 50 });
    const shots = [
      { t: 0, cap: "Mula–Mutha River · Pune", go: () => fly(at(6200, 0, 320, 400), look(9300), 4.5) },
      { t: 5, cap: "Building the city", go: () => fly(at(8100, 260, 140, 250), look(8700, 10), 7) },
      { t: 13, cap: "The riverbank comes alive", go: () => fly(at(8350, -120, 45, 120), look(8650, 6), 5.5) },
      { t: 19, cap: "Connecting the river", go: () => fly(at(8790, 180, 70, 200), look(8790, 4), 6) },
      {
        t: 26,
        cap: "The river comes alive",
        go: () => {
          fly(at(9050, 0, 26, 160), look(9700, -1), 5.5);
          try { api.setBathymetry?.(true); } catch { /* optional */ }
        },
      },
      {
        t: 32,
        cap: "River intelligence · pollution detection",
        go: async () => {
          try { api.setBathymetry?.(false); } catch { /* optional */ }
          const data = await api.ensurePollutionHotspots?.().catch(() => null);
          const h = data?.hotspots?.[0];
          // Data arrived after the finale began: don't pull the camera back to the hotspot.
          if (!h || run.cancelled || run.finale) return;
          run.hotspot = h;
          api.setPollutionHotspotsVisible?.(true);
          api.focusPollutionHotspot?.(h.id ?? h.rank, { durMs: 3500 });
          showPanel(h);
        },
      },
      {
        t: 39,
        cap: "",
        go: () => {
          run.finale = true;
          panelEl.classList.remove("is-on");
          linksEl.innerHTML = "";
          run.hotspot = null;
          api.setPollutionHotspotsVisible?.(false);
          fly(at(8400, 0, 900, 1400), look(8400), 6.5);
          titleEl.classList.add("is-final");
          titleEl.style.opacity = "1";
        },
      },
    ];

    function showPanel(h) {
      const fmt = (v, u) => (Number.isFinite(Number(v)) ? `${Number(v).toFixed(2)} ${u}` : "—");
      const rows = [
        ["BOD", fmt(h.maxBod, "mg/L")],
        ["COD", fmt(h.maxCod, "mg/L")],
        ["Nitrogen risk", h.nitrogen?.classLabel || "—"],
        ["Eutrophication", h.eutrophication?.classLabel || "—"],
        ["Coliform risk", h.coliform?.classLabel || "—"],
      ];
      panelEl.querySelector(".build-seq__src").textContent =
        `${h.name || "Hotspot"} · ${h.bodCodSourceLabel || "JalNetra water-quality layers"}`;
      panelEl.querySelector(".build-seq__rows").innerHTML = rows
        .map(([k, v]) => `<div class="build-seq__row"><span>${k}</span><b>${v}</b><span class="bar"><i></i></span></div>`)
        .join("");
      panelEl.classList.add("is-on");
      panelEl.querySelectorAll(".build-seq__row").forEach((r, i) => setTimeout(() => r.classList.add("is-on"), 700 + i * 450));
    }

    // Data links from the detected spot to the panel (projected every frame).
    const tmp = new THREE.Vector3();
    function drawLinks() {
      const h = run.hotspot;
      const camObj = ctx.cam?.camera || ctx.cam?.getCamera?.();
      if (!h || !camObj || !panelEl.classList.contains("is-on")) return;
      const loc = lonLatToLocal(h.lon, h.lat);
      tmp.set(loc.x, SURFACE_Y + 0.5, loc.z).project(camObj);
      if (tmp.z > 1) return;
      const x = (tmp.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-tmp.y * 0.5 + 0.5) * window.innerHeight;
      const r = panelEl.getBoundingClientRect();
      const s = 26;
      const lock = `<path class="build-seq__lock" d="M${x - s},${y - s + 8}v-8h8 M${x + s - 8},${y - s}h8v8 M${x + s},${y + s - 8}v8h-8 M${x - s + 8},${y + s}h-8v-8"/>`;
      const links = [0.3, 0.5, 0.7]
        .map((f, i) => `<path class="build-seq__link" style="animation-delay:${i * 0.2}s" d="M${x},${y} C${x + 120},${y - 60} ${r.left - 120},${r.top + r.height * f} ${r.left},${r.top + r.height * f}"/>`)
        .join("");
      linksEl.innerHTML = lock + links;
    }

    let shotIdx = 0;
    // The story clock starts after the shader recompile frames have rendered and advances by
    // each frame's time capped at 0.1 s (as the render loop), so a hitch can never skip a scene.
    let t = Math.max(0, Math.min(DURATION_S - 1, Number(opts.from) || 0));
    let warm = 3;
    let last = 0;
    let raf = 0;
    const tick = () => {
      if (run.cancelled) return;
      const now = performance.now();
      if (warm > 0) {
        warm--;
        last = now;
        raf = requestAnimationFrame(tick);
        return;
      }
      // Same 0.1 s cap as the render loop (main.js): camera flights and the story stay in step.
      t += Math.min(0.1, (now - last) / 1000);
      last = now;
      shared.uBuildT.value = t;
      while (shotIdx < shots.length && t >= shots[shotIdx].t) {
        const s = shots[shotIdx++];
        if (s.cap !== undefined) {
          capEl.style.opacity = s.cap ? "1" : "0";
          if (s.cap) capEl.textContent = s.cap;
        }
        void Promise.resolve(s.go()).catch((e) => console.warn("[build-seq]", e?.message || e));
      }
      // Title: visible for the opening, faded during construction, back for the finale.
      if (t > 4.5 && t < 39) titleEl.style.opacity = "0";
      drawLinks();
      if (t >= DURATION_S) {
        stop();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    run.cleanup = () => {
      cancelAnimationFrame(raf);
      shared.uBuildOn.value = 0;
      try { api.setBathymetry?.(false); } catch { /* optional */ }
      api.setPollutionHotspotsVisible?.(false);
      if (uiRoot) {
        uiRoot.style.opacity = "";
        uiRoot.style.pointerEvents = "";
      }
      if (controls) controls.enabled = prevControls;
      ov.style.transition = "opacity .8s ease";
      ov.style.opacity = "0";
      setTimeout(() => ov.remove(), 900);
      document.dispatchEvent(new CustomEvent("build-sequence-end"));
    };
    document.dispatchEvent(new CustomEvent("build-sequence-start"));
    raf = requestAnimationFrame(tick);
  }

  /** Restart from 0 s (camera, build cut and overlay all reset). */
  function replay() {
    stop();
    setTimeout(() => void play(), 950); // after the old overlay has faded out
  }

  return { play, stop, replay, isPlaying: () => !!running };
}
