/**
 * 2D map tool: 4 clicked points → polygon → silt area analysis (siltAreaAnalysis.js).
 * Scene side only: numbered markers, polygon outline, clipped real silt raster, hotspot markers.
 * Analysis runs once after P4; nothing is computed on pointer move.
 */
import * as THREE from "three";
import { SURFACE_Y } from "./river.js";
import { state } from "../state.js";
import { analyzeSiltPolygon } from "./siltAreaAnalysis.js";
/**
 * Share of the local water column (bed → surface).
 * Low stays a thin skin on the bed. Very High rises to the river surface.
 */
const SILT_COLUMN_FILL = [0.16, 0.42, 0.72, 0.97];
const SILT_CLASS_COLORS = [0x0d5c2e, 0x6b7a00, 0xc2410c, 0x991b1b];
const SURFACE_CLEARANCE_M = 0.12;
const RISE_MS = 1400;

function sedimentTopY(bedY, fill) {
  const ceiling = SURFACE_Y - SURFACE_CLEARANCE_M;
  const column = Math.max(0.45, ceiling - bedY);
  const f = Math.min(0.98, Math.max(0.1, Number(fill) || SILT_COLUMN_FILL[0]));
  return Math.min(ceiling, bedY + Math.max(0.4, column * f));
}

const MAX_POINTS = 4;
const POLY_COLOR = 0x00d8ff;
const LINE_Y = SURFACE_Y + 0.1;
const OVERLAY_Y = SURFACE_Y + 0.1;
/** On-screen sizes in CSS pixels (converted to world units per frame). */
const OUTLINE_PX = 1.5;
const MARKER_PX = 6;
const BADGE_PX = 20;
const tmpV = new THREE.Vector3();
const tmpUp = new THREE.Vector3();

function worldPerPixel(camera, at) {
  const h = window.innerHeight || 900;
  if (camera.isOrthographicCamera) return (camera.top - camera.bottom) / (camera.zoom || 1) / h;
  const d = camera.position.distanceTo(at);
  return (2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov || 50) / 2)) / h;
}

/** Flat XZ ribbon along the ring (one quad per edge + square joints). */
function setRibbon(geo, ring, closed, width) {
  const pos = [];
  const idx = [];
  const hw = width / 2;
  const quad = (a, b, c, d) => {
    const i = pos.length / 3;
    pos.push(a.x, LINE_Y, a.z, b.x, LINE_Y, b.z, c.x, LINE_Y, c.z, d.x, LINE_Y, d.z);
    idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  };
  const n = closed ? ring.length : ring.length - 1;
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1;
    const ox = (-(q.z - p.z) / len) * hw;
    const oz = ((q.x - p.x) / len) * hw;
    quad({ x: p.x + ox, z: p.z + oz }, { x: p.x - ox, z: p.z - oz }, { x: q.x + ox, z: q.z + oz }, { x: q.x - ox, z: q.z - oz });
  }
  for (const p of ring) {
    quad({ x: p.x - hw, z: p.z - hw }, { x: p.x + hw, z: p.z - hw }, { x: p.x - hw, z: p.z + hw }, { x: p.x + hw, z: p.z + hw });
  }
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
}

function getChainageM(x, z) {
  const chainage = window.__MM_SCENE__?.dataset?.chainage;
  if (!chainage || !chainage.length) return 0;
  let best = chainage[0];
  let minD = Infinity;
  for (const pt of chainage) {
    const d = Math.hypot(pt.x - x, pt.z - z);
    if (d < minD) { minD = d; best = pt; }
  }
  return best.meters;
}
function formatStation(meters) {
  const value = Math.max(0, Math.round(Number(meters) || 0));
  return Math.floor(value / 1000) + '+' + String(value % 1000).padStart(3, '0');
}

export function createSiltAreaTool() {
  const group = new THREE.Group();
  group.name = "siltAreaTool";
  group.visible = false;
  group.renderOrder = 45;

  const markerMat = new THREE.MeshBasicMaterial({
    color: POLY_COLOR,
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const markerGeo = new THREE.SphereGeometry(1.6, 14, 10);
  const markers = [];
  const labels = [];
  for (let i = 0; i < MAX_POINTS; i++) {
    const m = new THREE.Mesh(markerGeo, markerMat);
    m.visible = false;
    m.renderOrder = 47;
    m.frustumCulled = false;
    const s = makeBadgeSprite(`P${i + 1}`, "#ff4fd8");
    s.visible = false;
    markers.push(m);
    labels.push(s);
    group.add(m, s);
  }

  const edge = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshBasicMaterial({
      color: 0x00d8ff,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  for (const l of [edge]) {
    l.visible = false;
    l.frustumCulled = false;
    group.add(l);
  }
  edge.renderOrder = 46;
  let outlineRing = [];
  let outlineClosed = false;
  let outlineWpp = 0;
  let lastWpp = 0.5;

  /** @type {THREE.Mesh | null} */
  let overlay = null;
  /** @type {THREE.Mesh | null} */
  let mounds = null;
  const hotspotSprites = [];
  let selectedHotspot = null;

  const hoverMarker = new THREE.Mesh(
    new THREE.SphereGeometry(1.5, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthTest: false })
  );
  hoverMarker.visible = false;
  hoverMarker.renderOrder = 50;
  group.add(hoverMarker);

  /** @type {{x:number,z:number}[]} */
  let points = [];
  let active = false;
  let suspended = false;
  let result = null;
  let runId = 0;
  /** 3D column scale for a predicted month draped on its nearest observed raster. */
  let displayScale = 1;

  function emit(extra = {}) {
    document.dispatchEvent(new CustomEvent("silt-analysis-change", { detail: { ...snapshot(), ...extra } }));
  }

  function snapshot() {
    return {
      active,
      suspended,
      count: points.length,
      phase: !active ? "off" : points.length < MAX_POINTS ? "select" : result ? "done" : "analyzing",
      points: points.map((p, i) => ({ id: `P${i + 1}`, ...p })),
      result,
    };
  }

  function rebuildOutline(wpp) {
    outlineWpp = wpp;
    setRibbon(edge.geometry, outlineRing, outlineClosed, OUTLINE_PX * wpp);
  }

  function drawOutline(ring, closed) {
    outlineRing = ring.slice();
    outlineClosed = closed;
    if (ring.length < 2) {
      edge.visible = false;
      return;
    }
    rebuildOutline(lastWpp);
    edge.visible = true;
  }

  function clearOverlay() {
    try {
      window.__MM_SCENE__?.updateSiltWaterMode?.(false);
    } catch (e) {
      console.warn("Failed to clear water silt mode", e);
    }
    if (overlay) {
      overlay.traverse((o) => {
        o.geometry?.dispose?.();
        if (o.material) {
          o.material.map?.dispose?.();
          o.material.dispose?.();
        }
      });
      group.remove(overlay);
      overlay = null;
    }
    mounds = null;
    for (const s of hotspotSprites) {
      group.remove(s);
      s.material.map?.dispose();
      s.material.dispose();
    }
    hotspotSprites.length = 0;
    selectedHotspot = null;
  }

  function getDepthAt(x, z) {
    const bathyPts = window.__MM_SCENE__?.dataset?.points ?? [];
    if (!bathyPts.length) return 2.0;
    
    let best = bathyPts[0];
    let bestD2 = Infinity;
    // We must check a sufficient number of points without skipping the local cluster.
    // Since this runs per vertex, we use a simple distance threshold.
    for (let i = 0; i < bathyPts.length; i += 2) {
      const p = bathyPts[i];
      if (Math.abs(p.x - x) > 300 || Math.abs(p.z - z) > 300) continue;
      const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d2 < bestD2) { bestD2 = d2; best = p; }
    }
    // Fallback if absolutely no points found within 300m
    if (bestD2 === Infinity) return 2.0;
    return best.depth;
  }

  /** Same bed the river draws (survey depth × depth exaggeration), so silt lies on it. */
  function bedSceneY(x, z) {
    const exag = Math.max(1, Number(state.depthExaggeration) || 1);
    return SURFACE_Y - getDepthAt(x, z) * exag;
  }

  function buildOverlay(clip) {
    try {
      window.__MM_SCENE__?.updateSiltWaterMode?.(true, points);
    } catch (e) {
      console.warn("Failed to update water silt mode", e);
    }
    overlay = new THREE.Group();
    
    const cw = clip.width;
    const ch = clip.height;
    const { nw, ne, sw, se } = clip.corners;
    
    const vPos = [];
    const vColor = [];
    const indices = [];
    
    
    const valid = new Uint8Array(cw * ch);
    const topY = new Float32Array(cw * ch);
    const botY = new Float32Array(cw * ch);
    
    const rawFactor = new Float32Array(cw * ch);
    const rawR = new Float32Array(cw * ch);
    const rawG = new Float32Array(cw * ch);
    const rawB = new Float32Array(cw * ch);
    const ptX = new Float32Array(cw * ch);
    const ptZ = new Float32Array(cw * ch);
    
    const colors = SILT_CLASS_COLORS.map((c) => new THREE.Color(c));
    
    // Pass 1: Extract Data
    for (let iy = 0; iy < ch; iy++) {
      for (let ix = 0; ix < cw; ix++) {
        const k = iy * cw + ix;
        const alpha = clip.data[k * 4 + 3];
        
        const u = cw > 1 ? ix / (cw - 1) : 0;
        const v = ch > 1 ? iy / (ch - 1) : 0;
        
        const x = (1 - v) * ((1 - u) * nw.x + u * ne.x) + v * ((1 - u) * sw.x + u * se.x);
        const z = (1 - v) * ((1 - u) * nw.z + u * ne.z) + v * ((1 - u) * sw.z + u * se.z);
        
        // Surveyed bed, not the land DTM. The DTM inside the channel is the water
        // surface, which pinned the silt to a slab on top of the river.
        const bedY = bedSceneY(x, z);
        let severity = 0.0;
        let col = colors[0];
        
        if (alpha >= 195) {
          const clsIdx = Math.round((alpha - 200) / 10);
          if (clsIdx >= 0 && clsIdx <= 3) {
            severity = SILT_COLUMN_FILL[clsIdx] * displayScale;
            col = colors[clsIdx];
            valid[k] = 1;
          }
        }

        // Every classified cell inside the polygon is drawn, including the middle.
        // A bed at or above the water surface still gets a column under the surface.
        const ceiling = SURFACE_Y - SURFACE_CLEARANCE_M;
        botY[k] = bedY < ceiling - 0.35 ? bedY : ceiling - 0.45;
        rawFactor[k] = severity;
        
        rawR[k] = col.r;
        rawG[k] = col.g;
        rawB[k] = col.b;
        
        ptX[k] = x;
        ptZ[k] = z;
      }
    }
    
    // Pass 2: Smooth severity fraction & color
    const blurRadius = 2; // Smooths the stepped pixel boundaries
    for (let iy = 0; iy < ch; iy++) {
      for (let ix = 0; ix < cw; ix++) {
        const k = iy * cw + ix;
        
        let sumFactor = 0, sumR = 0, sumG = 0, sumB = 0, weight = 0;
        for (let dy = -blurRadius; dy <= blurRadius; dy++) {
          for (let dx = -blurRadius; dx <= blurRadius; dx++) {
            const nx = ix + dx;
            const ny = iy + dy;
            if (nx >= 0 && nx < cw && ny >= 0 && ny < ch) {
              const nk = ny * cw + nx;
              if (valid[nk]) {
                const w = 1.0 / (1.0 + dx*dx + dy*dy);
                sumFactor += rawFactor[nk] * w;
                sumR += rawR[nk] * w;
                sumG += rawG[nk] * w;
                sumB += rawB[nk] * w;
                weight += w;
              }
            }
          }
        }
        
        // If entirely outside valid region, weight is 0. Keep original.
        const factor = weight > 0 ? sumFactor / weight : rawFactor[k];
        topY[k] = sedimentTopY(botY[k], factor) + 0.04;
        if (weight > 0) {
          vPos.push(ptX[k], topY[k], ptZ[k]);
          vColor.push(sumR / weight, sumG / weight, sumB / weight);
        } else {
          vPos.push(ptX[k], topY[k], ptZ[k]);
          vColor.push(rawR[k], rawG[k], rawB[k]);
        }
      }
    }
    
    const offset = cw * ch;
    
    for (let iy = 0; iy < ch; iy++) {
      for (let ix = 0; ix < cw; ix++) {
        const k = iy * cw + ix;
        // Bottom Vertex
        vPos.push(ptX[k], botY[k], ptZ[k]);
        // Darken bottom vertices
        vColor.push(rawR[k] * 0.48, rawG[k] * 0.48, rawB[k] * 0.48);
      }
    }
    
    const isQuadDrawn = (qx, qy) => {
      if (qx < 0 || qx >= cw - 1 || qy < 0 || qy >= ch - 1) return false;
      const k00 = qy * cw + qx;
      const k10 = k00 + 1;
      const k01 = (qy + 1) * cw + qx;
      const k11 = k01 + 1;
      return valid[k00] && valid[k10] && valid[k01] && valid[k11];
    };

    for (let iy = 0; iy < ch - 1; iy++) {
      for (let ix = 0; ix < cw - 1; ix++) {
        if (!isQuadDrawn(ix, iy)) continue;
        
        const k00 = iy * cw + ix;
        const k10 = k00 + 1;
        const k01_idx = (iy + 1) * cw + ix;
        const k11_idx = k01_idx + 1;
        
        // TOP FACES
        indices.push(k00, k01_idx, k10);
        indices.push(k10, k01_idx, k11_idx);
        
        // BOTTOM FACES
        indices.push(offset + k00, offset + k10, offset + k01_idx);
        indices.push(offset + k10, offset + k11_idx, offset + k01_idx);
        
        // WALLS
        if (!isQuadDrawn(ix - 1, iy)) {
          indices.push(k00, offset + k00, k01_idx);
          indices.push(k01_idx, offset + k00, offset + k01_idx);
        }
        if (!isQuadDrawn(ix + 1, iy)) {
          indices.push(k11_idx, offset + k11_idx, k10);
          indices.push(k10, offset + k11_idx, offset + k10);
        }
        if (!isQuadDrawn(ix, iy - 1)) {
          indices.push(k10, offset + k10, k00);
          indices.push(k00, offset + k10, offset + k00);
        }
        if (!isQuadDrawn(ix, iy + 1)) {
          indices.push(k01_idx, offset + k01_idx, k11_idx);
          indices.push(k11_idx, offset + k01_idx, offset + k11_idx);
        }
      }
    }
    
    const nTop = cw * ch;
    const lift = new Float32Array(vPos.length / 3);
    for (let i = 0; i < nTop; i++) lift[i] = Math.max(0, vPos[i * 3 + 1] - botY[i]);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(vPos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(vColor, 3));
    geo.setAttribute("aLift", new THREE.Float32BufferAttribute(lift, 1));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const growUniform = { value: 0 };
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: true,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -8,
      polygonOffsetUnits: -4,
    });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrow = growUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nattribute float aLift;\nuniform float uGrow;",
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\ntransformed.y -= aLift * (1.0 - uGrow);",
        );
    };
    mat.customProgramCacheKey = () => "siltColumnGrow";
    
    mounds = new THREE.Mesh(geo, mat);
    mounds.name = "siltSediment3d";
    mounds.frustumCulled = false;
    mounds.renderOrder = 22;
    mounds.userData.growUniform = growUniform;
    mounds.userData.growStart = performance.now();
    overlay.add(mounds);
    
    group.add(overlay);
  }

  function buildHotspots(list) {
    for (const h of list) {
      const s = makeBadgeSprite(h.id, h.dominant === "Very High" ? "#991B1B" : "#C2410C");
      const clsIdx = ["Low", "Moderate", "High", "Very High"].indexOf(h.dominant);
      const topY = sedimentTopY(bedSceneY(h.x, h.z), SILT_COLUMN_FILL[Math.max(0, clsIdx)]);
      
      s.position.set(h.x, topY + 0.3, h.z); // 0.3m visual offset
      s.userData.hotspot = h;
      s.renderOrder = 48;
      hotspotSprites.push(s);
      group.add(s);
    }
  }

  /**
   * Elevated oblique view. The polygon centroid stays the target.
   * Distance comes from the real P1–P4 extent so all four markers fit.
   * focus, when set, is one selected point.
   */
  function frameOverview(focus) {
    const cam = window.__MM_SCENE__?.cameraSystem;
    if (!cam?.setPose || points.length < 3) return false;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of points) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const cx = focus ? focus.x : (minX + maxX) / 2;
    const cz = focus ? focus.z : (minZ + maxZ) / 2;
    const diag = Math.hypot(maxX - minX, maxZ - minZ);
    const span = focus ? Math.max(diag * 0.46, 18) : Math.max(diag, 26);
    const fov = 40;
    const fit = span / 0.58;
    const distance = fit / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    const elev = THREE.MathUtils.degToRad(46);
    const horiz = distance * Math.cos(elev);
    const vert = distance * Math.sin(elev);
    const bed = bedSceneY(cx, cz);
    const controls = cam.controls;
    if (controls?.mouseButtons && THREE.MOUSE) {
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      controls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
      controls.enablePan = true;
      controls.enableZoom = true;
      controls.enableRotate = true;
    }
    return cam.setPose(
      new THREE.Vector3(cx + horiz * 0.28, bed + vert, cz + horiz),
      new THREE.Vector3(cx, bed + 1.6, cz),
      { releaseControls: true, lockControls: false, fov },
    );
  }

  const sceneCanvas = document.getElementById("scene");
  sceneCanvas?.addEventListener("dblclick", (event) => {
    if (!active || points.length < MAX_POINTS) return;
    if (event.target?.closest?.("button, a, input, select, textarea, .silt-pro-dashboard, .silt-pro-top-bar, .silt-chart-modal")) return;
    const cam = window.__MM_SCENE__?.camera;
    const rect = sceneCanvas.getBoundingClientRect();
    if (!cam || rect.width < 2) {
      frameOverview(null);
      return;
    }
    const sx = event.clientX - rect.left;
    const sy = event.clientY - rect.top;
    let best = -1;
    let bestD = 36;
    for (let i = 0; i < points.length; i++) {
      tmpV.set(points[i].x, LINE_Y, points[i].z).project(cam);
      if (tmpV.z > 1) continue;
      const px = (tmpV.x * 0.5 + 0.5) * rect.width;
      const py = (-tmpV.y * 0.5 + 0.5) * rect.height;
      const d = Math.hypot(px - sx, py - sy);
      if (d < bestD) { bestD = d; best = i; }
    }
    frameOverview(best >= 0 ? points[best] : null);
  });

  async function runAnalysis(opts = {}) {
    const id = ++runId;
    const scene = window.__MM_SCENE__;
    const periodId = opts.periodId || scene?.getSiltClassificationPeriod?.() || undefined;
    if (!opts.quiet) emit();
    try {
      const res = await analyzeSiltPolygon(points, {
        classPeriod: periodId,
        volumePeriod: periodId,
        dataset: scene?.dataset ?? undefined,
      });
      if (id !== runId || !active) return;
      result = res;
      clearOverlay();
      drawOutline(res.ring, true);
      if (res.clip) buildOverlay(res.clip);
      if (res.hotspots?.length) buildHotspots(res.hotspots);
      if (!opts.keepCamera && points.length >= 3) frameOverview(null);
      emit();
    } catch (err) {
      if (id !== runId) return;
      console.warn("[silt-analysis] failed", err);
      result = { available: false, reason: "Silt dataset unavailable", error: String(err?.message || err) };
      emit();
    }
  }

  /**
   * @param {string} periodId  raster month to drape (YYYY-MM)
   * @param {{ scale?: number }} [opts]  thickness scale for PREDICTED / MODELLED months
   *   (selected month's thickness ÷ the draped observed month's thickness)
   */
  function setPeriod(periodId, opts = {}) {
    if (!active || points.length < MAX_POINTS || !periodId) return snapshot();
    const scale = Math.min(3, Math.max(0.2, Number(opts.scale) || 1));
    const scaleChanged = Math.abs(scale - displayScale) > 1e-3;
    displayScale = scale;
    if (result?.source?.classPeriod === periodId) {
      if (scaleChanged && result.clip) {
        clearOverlay();
        drawOutline(result.ring, true);
        buildOverlay(result.clip);
        if (result.hotspots?.length) buildHotspots(result.hotspots);
      }
      return snapshot();
    }
    void runAnalysis({ periodId, keepCamera: true, quiet: true });
    return snapshot();
  }

  /** Re-draw a saved area (silt Areas A–D) and analyse it. */
  function loadPoints(list) {
    if (!active || suspended || !Array.isArray(list) || list.length < MAX_POINTS) return snapshot();
    reset({ silent: true });
    for (const p of list.slice(0, MAX_POINTS)) addPoint(p.x, p.z);
    return snapshot();
  }

  function addPoint(x, z) {
    if (!active || suspended || points.length >= MAX_POINTS) return snapshot();
    const i = points.length;
    points.push({ x, z });
    markers[i].position.set(x, LINE_Y, z);
    
    const m = getChainageM(x, z);
    const lbl = `P${i + 1}\nCH ${formatStation(m)}`;
    if (labels[i]) {
      group.remove(labels[i]);
      labels[i].material.map?.dispose();
      labels[i].material.dispose();
    }
    const s = makeBadgeSprite(lbl, "#00d8ff");
    s.position.set(x, LINE_Y + 15, z);
    s.renderOrder = 47;
    labels[i] = s;
    group.add(s);
    
    markers[i].visible = true;
    
    labels[i].visible = true;
    drawOutline(points, false);
    if (points.length === MAX_POINTS) void runAnalysis();
    else emit();
    return snapshot();
  }

  function reset({ silent = false } = {}) {
    runId++;
    points = [];
    result = null;
    displayScale = 1;
    for (const m of markers) m.visible = false;
    for (const l of labels) l.visible = false;
    edge.visible = false;
    outlineRing = [];
    clearOverlay();
    hoverMarker.visible = false;
    if (!silent) emit();
  }

  function syncState() {
    if (active && !suspended) state.active2DAnalysis = "silt";
    else if (state.active2DAnalysis === "silt") state.active2DAnalysis = null;
    group.visible = active && !suspended;
  }

  function setActive(on) {
    const next = !!on;
    active = next;
    suspended = false;
    syncState();
    if (!next) reset({ silent: true });
    emit();
  }

  /** Leaving 2D keeps points/results but hides them; returning to 2D restores the same analysis. */
  function setSuspended(on) {
    const next = !!on && active;
    if (next === suspended) return;
    suspended = next;
    syncState();
    emit();
  }

  /** @param {THREE.Raycaster} raycaster */
  function pickHotspot(raycaster) {
    if (!hotspotSprites.length) return null;
    const hit = raycaster.intersectObjects(hotspotSprites, false)[0];
    return hit ? hit.object.userData.hotspot : null;
  }

  function pickVolume(raycaster) {
    if (!active || suspended || !mounds || !result?.clip) return null;
    const hit = raycaster.intersectObject(mounds, false)[0];
    if (!hit) return null;
    
    // Convert world X,Z to clip texture coordinates
    const clip = result.clip;
    const { nw, se } = clip.corners;
    const tX = (hit.point.x - nw.x) / (se.x - nw.x);
    const tY = (hit.point.z - nw.z) / (se.z - nw.z);
    if (tX < 0 || tX >= 1 || tY < 0 || tY >= 1) return null;
    
    const px = Math.floor(tX * clip.width);
    const py = Math.floor(tY * clip.height);
    const idx = (py * clip.width + px) * 4;
    
    if (clip.data[idx + 3] === 0) return null;
    
    // Classify using the class definitions from siltAreaAnalysis.js (or approximated)
    const r = clip.data[idx], g = clip.data[idx+1], b = clip.data[idx+2];
    let label = "Unknown", col = "transparent";
    if (r > 200 && g < 100) { label = "Very High"; col = "#ef4444"; }
    else if (r > 200 && g > 100 && g < 200) { label = "High"; col = "#f97316"; }
    else if (r > 200 && g > 200) { label = "Moderate"; col = "#eab308"; }
    else if (g > 150) { label = "Low"; col = "#22c55e"; }
    else return null;

    return {
      wx: hit.point.x,
      wz: hit.point.z,
      label,
      color: col
    };
  }

  function selectHotspot(id) {
    selectedHotspot = id || null;
    for (const s of hotspotSprites) {
      s.userData.selected = s.userData.hotspot.id === selectedHotspot;
    }
    const h = result?.hotspots?.find((x) => x.id === selectedHotspot) || null;
    document.dispatchEvent(new CustomEvent("silt-hotspot-select", { detail: h }));
    return h;
  }

  function setHoverMarker(wx, wz) {
    const d = getDepthAt(wx, wz);
    hoverMarker.position.set(wx, Math.min(SURFACE_Y - d + 2.0, SURFACE_Y - 0.2), wz);
    hoverMarker.visible = true;
  }

  function removeHoverMarker() {
    hoverMarker.visible = false;
  }

  function update(camera) {
    if (!group.visible || !camera) return;
    const ref = outlineRing[0] ? tmpV.set(outlineRing[0].x, LINE_Y, outlineRing[0].z) : camera.position;
    const wpp = worldPerPixel(camera, ref);
    if (!(wpp > 0)) return;
    lastWpp = wpp;
    if (edge.visible && Math.abs(wpp - outlineWpp) > outlineWpp * 0.08) rebuildOutline(wpp);
    const up = tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    up.y = 0;
    if (up.lengthSq() < 1e-6) up.set(0, 0, -1);
    up.normalize().multiplyScalar(BADGE_PX * 1.1 * wpp);
    for (let i = 0; i < MAX_POINTS; i++) {
      if (!markers[i].visible) continue;
      const m = markers[i].position;
      markers[i].scale.setScalar((MARKER_PX * wpp) / 1.6);
      const lift = Math.max(1.4, MARKER_PX * wpp);
      markers[i].position.y = LINE_Y + lift;
      labels[i].scale.set(BADGE_PX * 2.2 * wpp, BADGE_PX * 1.15 * wpp, 1);
      labels[i].position.set(m.x + up.x * 1.6, LINE_Y + lift * 2.4, m.z + up.z * 1.6);
    }
    for (const s of hotspotSprites) {
      const k = BADGE_PX * wpp * (s.userData.selected ? 1.3 : 1);
      s.scale.set(k * 2, k, 1);
      // Lift hotspots along with the block
      const targetBaseY = Math.min(SURFACE_Y - getDepthAt(s.userData.hotspot.x, s.userData.hotspot.z) + 2.0, SURFACE_Y - 0.2);
      s.position.y = targetBaseY + (overlay ? overlay.userData.popupCurrentY : 0);
    }
    
    // Animate block popup
    if (overlay) {
      const target = overlay.userData.popupTargetY || 0;
      let curr = overlay.userData.popupCurrentY || 0;
      if (Math.abs(target - curr) > 0.01) {
        curr += (target - curr) * 0.1;
        overlay.userData.popupCurrentY = curr;
        overlay.position.y = curr;
      }
    }
    const grow = mounds?.userData?.growUniform;
    if (grow && grow.value < 1) {
      const t = Math.min(1, (performance.now() - mounds.userData.growStart) / RISE_MS);
      grow.value = 1 - (1 - t) ** 3;
    }
  }

  return {
    group,
    setActive,
    addPoint,
    setPeriod,
    loadPoints,
    reset: () => reset(),
    pickHotspot, pickVolume,
    selectHotspot,
    setHoverMarker, removeHoverMarker,
    update,
    setSuspended,
    setCutaway: (on) => {
      const riverMat = window.__MM_SCENE__?.river?.mesh?.material;
      if (!riverMat) return;
      if (!on || points.length < 3) {
        riverMat.clippingPlanes = null;
        riverMat.clipIntersection = false;
        if (overlay) {
          overlay.userData.popupTargetY = 0;
        }
        return;
      }
      
      const planes = [];
      for (let i = 0; i < points.length; i++) {
        const p1 = points[i];
        const p2 = points[(i + 1) % points.length];
        const dx = p2.x - p1.x;
        const dz = p2.z - p1.z;
        const normal = new THREE.Vector3(-dz, 0, dx).normalize();
        
        const cx = points.reduce((s, p) => s + p.x, 0) / points.length;
        const cz = points.reduce((s, p) => s + p.z, 0) / points.length;
        const toCenter = new THREE.Vector3(cx - p1.x, 0, cz - p1.z);
        if (normal.dot(toCenter) > 0) normal.negate();
        planes.push(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(p1.x, 0, p1.z)));
      }
      riverMat.clipIntersection = true;
      riverMat.clippingPlanes = planes;
      
      if (overlay) {
          overlay.userData.popupTargetY = 0;
        }
    },
    frameSiltOverview() {
      frameOverview(null);
    },
    editSiltAnalysis: () => {
      reset({ silent: true });
      hintEl && (hintEl.hidden = false); // this should be handled by event listener
      emit();
    },
    isActive: () => active,
    isAccepting: () => active && !suspended && points.length < MAX_POINTS,
    getSnapshot: snapshot,
  };
}

function makeBadgeSprite(text, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.beginPath();
  ctx.roundRect(6, 6, 116, 52, 24);
  ctx.fillStyle = "rgba(10, 14, 24, 0.9)";
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const lines = text.split("\n");
  if (lines.length > 1) {
    ctx.font = "800 24px Inter, system-ui, sans-serif";
    ctx.fillText(lines[0], 64, 24);
    ctx.font = "600 16px Inter, system-ui, sans-serif";
    ctx.fillText(lines[1], 64, 46);
  } else {
    ctx.font = "800 32px Inter, system-ui, sans-serif";
    ctx.fillText(text, 64, 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false }),
  );
  spr.renderOrder = 48;
  spr.frustumCulled = false;
  spr.scale.set(12, 6, 1);
  return spr;
}
