/**
 * Ranked Mula–Mutha pollution hotspot markers.
 * Positions come from public/data/mula_mutha/pollution_hotspots.json.
 */
import * as THREE from "three";
import { state } from "../state.js";
import { lonLatToLocal } from "../geo/geoReference.js";
import { metersToStation, nearestChainage } from "./chainageMarkers.js";
import { terrainHeightAt } from "./terrain.js";
import { SURFACE_Y } from "./river.js";
import { MULA_MUTHA_NEIGHBORHOODS } from "../geo/neighborhoods.js";
import {
  MAIN_BODCOD_EVENT,
  loadBodCodPixels,
  mainBodCodLabel,
  mainBodCodStatus,
  peakBodCodInBox,
} from "../services/bodCodPixelService.js";

export const POLLUTION_HOTSPOTS_URL = "/data/mula_mutha/pollution_hotspots.json";
const RIVER_ADJACENT_HOTSPOT_RANKS = new Set([2, 4, 6, 7, 8]);
const MAX_HOTSPOT_SNAP_DISTANCE_M = 250;
const BANK_MARKER_OFFSET_M = 3;

export function createPollutionHotspotLayer(dataset = {}) {
  const group = new THREE.Group();
  group.name = "pollutionHotspotLayer";
  group.visible = false;
  group.renderOrder = 46;

  let data = null;
  const nodes = [];
  const neighborhoodLabelGroups = [];
  let loadPromise = null;
  let selectedId = null;
  const stations = dataset?.corridor?.stations || [];
  const calloutLayer = document.createElement("div");
  calloutLayer.className = "hotspot-neighborhood-label-layer";
  calloutLayer.hidden = true;
  document.body.appendChild(calloutLayer);

  function nearestRiverBankPoint(point) {
    let best = null;
    for (const station of stations) {
      if (
        !Number.isFinite(station.x) ||
        !Number.isFinite(station.z) ||
        !Number.isFinite(station.flowX) ||
        !Number.isFinite(station.flowZ)
      ) {
        continue;
      }

      const normalX = -station.flowZ;
      const normalZ = station.flowX;
      const baseHalfWidth = Number(station.halfWidth);
      const leftHalfWidth =
        Number(station.wetHalfLeft) > 0 ? Number(station.wetHalfLeft) : baseHalfWidth;
      const rightHalfWidth =
        Number(station.wetHalfRight) > 0 ? Number(station.wetHalfRight) : baseHalfWidth;
      const sides = [
        { halfWidth: leftHalfWidth, direction: -1 },
        { halfWidth: rightHalfWidth, direction: 1 },
      ];
      for (const side of sides) {
        const halfWidth = Number(side.halfWidth);
        if (!(halfWidth > 0)) continue;
        const bankX = station.x + normalX * side.direction * halfWidth;
        const bankZ = station.z + normalZ * side.direction * halfWidth;
        const distance = Math.hypot(bankX - point.x, bankZ - point.z);
        if (!best || distance < best.distance) {
          best = {
            x: bankX + normalX * side.direction * BANK_MARKER_OFFSET_M,
            z: bankZ + normalZ * side.direction * BANK_MARKER_OFFSET_M,
            distance,
          };
        }
      }
    }
    return best;
  }

  function clear() {
    for (const labels of neighborhoodLabelGroups) {
      for (const label of labels) label.element.remove();
    }
    neighborhoodLabelGroups.length = 0;
    for (const n of nodes) {
      n.traverse?.((o) => {
        o.geometry?.dispose?.();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            m.map?.dispose?.();
            m.dispose?.();
          });
        }
      });
      group.remove(n);
    }
    nodes.length = 0;
  }

  function ring(inner, outer, color, opacity) {
    const mesh = new THREE.Mesh(
      new THREE.RingGeometry(inner, outer, 64),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    mesh.rotation.x = -Math.PI / 2;
    mesh.renderOrder = 47;
    return mesh;
  }

  function mg(v) {
    return Number.isFinite(Number(v)) ? Number(v).toFixed(2) : "N/A";
  }

  function formatNeighborhoodDistance(meters) {
    return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(2)} km`;
  }

  function neighboringNeighborhoods(point) {
    return MULA_MUTHA_NEIGHBORHOODS
      .map((area) => {
        const local = lonLatToLocal(area.lon, area.lat);
        const ground = terrainHeightAt(local.x, local.z, stations);
        return {
          name: area.name,
          distance: Math.hypot(local.x - point.x, local.z - point.z),
          world: new THREE.Vector3(
            local.x,
            Math.max(SURFACE_Y, Number.isFinite(ground) ? ground : SURFACE_Y) + 2,
            local.z,
          ),
        };
      })
      .sort((a, b) => a.distance - b.distance);
  }

  function label(h, nearbyAreas) {
    const c = document.createElement("canvas");
    c.width = 1000;
    c.height = 320;
    const ctx = c.getContext("2d");
    ctx.clearRect(0, 0, c.width, c.height);
    const x = 12;
    const y = 8;
    const w = 976;
    const hgt = 254;
    const r = 18;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + hgt, r);
    ctx.arcTo(x + w, y + hgt, x, y + hgt, r);
    ctx.arcTo(x, y + hgt, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
    ctx.fillStyle = "rgba(7, 18, 26, 0.94)";
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = "#E53935";
    ctx.stroke();
    const tip = y + hgt;
    ctx.beginPath();
    ctx.moveTo(484, tip - 1);
    ctx.lineTo(516, tip - 1);
    ctx.lineTo(500, tip + 22);
    ctx.closePath();
    ctx.fillStyle = "rgba(7, 18, 26, 0.94)";
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(486, tip);
    ctx.lineTo(500, tip + 20);
    ctx.lineTo(514, tip);
    ctx.strokeStyle = "#E53935";
    ctx.stroke();
    const sev = String(h.severity || h.shadeLabel || "Hotspot");
    ctx.textAlign = "center";
    ctx.fillStyle = "#E53935";
    ctx.font = "700 30px Segoe UI, Arial, sans-serif";
    ctx.fillText(`#${h.rank}  ·  ${sev}`, 500, 60, 340);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 29px Segoe UI, Arial, sans-serif";
    ctx.fillText(
      `LAT ${Number(h.lat).toFixed(6)}  ·  LON ${Number(h.lon).toFixed(6)}`,
      500,
      142,
      920,
    );
    ctx.font = "600 24px Segoe UI, Arial, sans-serif";
    ctx.fillText(`BOD  ${mg(h.maxBod)} mg/L    |    COD  ${mg(h.maxCod)} mg/L`, 500, 188);
    ctx.fillStyle = "#FFFFFF";
    ctx.font = "600 21px Segoe UI, Arial, sans-serif";
    const nearestText = nearbyAreas
      .slice(0, 2)
      .map((area) => `${area.name} ${formatNeighborhoodDistance(area.distance)}`)
      .join("  ·  ");
    ctx.fillText(nearestText, 500, 232, 940);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }));
    spr.scale.set(20.6, 20.6 * (320 / 1000), 1);
    spr.center.set(0.5, 0);
    spr.position.y = 5.1;
    spr.visible = false;
    spr.renderOrder = 50;
    return spr;
  }

  function makeNeighborhoodLabel(area) {
    if (!area) return null;
    const el = document.createElement("div");
    el.className = "hotspot-neighborhood-label";
    el.hidden = true;
    const arrow = document.createElement("span");
    arrow.className = "hotspot-neighborhood-label__arrow";
    arrow.setAttribute("aria-hidden", "true");
    const name = document.createElement("strong");
    name.className = "hotspot-neighborhood-label__name";
    name.textContent = area.name;
    const distance = document.createElement("span");
    distance.className = "hotspot-neighborhood-label__distance";
    distance.textContent = formatNeighborhoodDistance(area.distance);
    el.append(arrow, name, distance);
    calloutLayer.appendChild(el);
    return { element: el, world: area.world, distance: area.distance, name: area.name };
  }

  function build(hotspots) {
    clear();
    const chain = dataset?.chainage || [];
    for (const h of hotspots || []) {
      let local;
      try { local = lonLatToLocal(h.lon, h.lat); } catch { continue; }
      if (!Number.isFinite(local?.x) || !Number.isFinite(local?.z)) continue;
      const near = nearestChainage(local.x, local.z, chain);
      const nearBank = nearestRiverBankPoint(local);
      const markerLocal =
        RIVER_ADJACENT_HOTSPOT_RANKS.has(Number(h.rank)) &&
        nearBank &&
        nearBank.distance <= MAX_HOTSPOT_SNAP_DISTANCE_M
          ? nearBank
          : local;
      if (near && Number.isFinite(near.meters)) {
        h.chainageMeters = near.meters;
        h.chainageLabel = near.label || metersToStation(near.meters);
        h.name = `CH ${h.chainageLabel}`;
      }
      const ground = terrainHeightAt(markerLocal.x, markerLocal.z, stations);
      const y = Math.max(SURFACE_Y, Number.isFinite(ground) ? ground : SURFACE_Y) + 0.55;
      const root = new THREE.Group();
      root.name = `pollutionHotspot_${h.rank}`;
      root.position.set(markerLocal.x, y, markerLocal.z);
      root.userData.hotspot = h;
      const outer = ring(5.6, 9.4, 0xffd600, 0.38);
      const mid = ring(2.5, 4.7, 0xe53935, 0.9);
      const edge = ring(9.05, 9.7, 0xffd600, 0.85);
      const pinMat = new THREE.MeshBasicMaterial({ color: 0xffd600 });
      const pin = new THREE.Mesh(new THREE.ConeGeometry(0.78, 3.1, 16), pinMat);
      pin.rotation.x = Math.PI;
      pin.position.y = 1.9;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 12), pinMat);
      head.position.y = 3.35;
      const nearbyAreas = neighboringNeighborhoods(markerLocal);
      const card = label(h, nearbyAreas);
      root.userData.parts = { outer, mid, edge, pinMat, card };
      root.userData.neighborhoodLabels = nearbyAreas.map((area) => makeNeighborhoodLabel(area));
      neighborhoodLabelGroups.push(root.userData.neighborhoodLabels);
      root.add(outer, mid, edge, pin, head, card);
      group.add(root);
      nodes.push(root);
    }
  }

  /**
   * Replace each cell's BOD/COD with the current JalNetra main BOD/COD (live → most recent →
   * saved): the highest pixel inside the hotspot's 0.008° cell, else the nearest pixel.
   * Rank/score stay as analysed offline; only the displayed mg/L values change.
   */
  const CELL_DEG = 0.008;
  function applyMainBodCod() {
    const list = data?.hotspots || [];
    const status = mainBodCodStatus();
    if (!list.length || status.source === "none") return false;
    const label = mainBodCodLabel(status);
    for (const h of list) {
      const [kLon, kLat] = String(h.id || "").split(":").map(Number);
      const box = Number.isFinite(kLon) && Number.isFinite(kLat)
        ? [kLon, kLat, kLon + CELL_DEG, kLat + CELL_DEG]
        : [h.lon - CELL_DEG / 2, h.lat - CELL_DEG / 2, h.lon + CELL_DEG / 2, h.lat + CELL_DEG / 2];
      const hit = peakBodCodInBox(...box);
      if (!hit) continue;
      if (h.savedMaxBod === undefined) {
        h.savedMaxBod = h.maxBod ?? null;
        h.savedMaxCod = h.maxCod ?? null;
      }
      h.maxBod = h.bod = +hit.bod.toFixed(2);
      h.maxCod = h.cod = +hit.cod.toFixed(2);
      h.bodCodSource = status.source;
      h.bodCodSourceLabel = hit.inCell ? label : `${label} · nearest pixel ${hit.distM} m`;
      h.observationDate = status.imageDate || "N/A";
    }
    if (data.availability) {
      data.availability.bodCod =
        status.source === "live" ? "LIVE" : status.source === "recent" ? "MOST RECENT" : "SAVED";
    }
    return true;
  }

  function refreshFromMainBodCod() {
    if (!applyMainBodCod()) return;
    const sel = selectedId;
    build(data.hotspots || []);
    if (sel) setSelected(sel);
    document.dispatchEvent(new CustomEvent("pollution-hotspots-updated", { detail: { data } }));
  }
  document.addEventListener(MAIN_BODCOD_EVENT, () => {
    if (data) refreshFromMainBodCod();
  });

  async function ensureLoaded() {
    if (data) return data;
    if (loadPromise) return loadPromise;
    loadPromise = (async () => {
      const res = await fetch(POLLUTION_HOTSPOTS_URL, { cache: "no-cache" });
      if (!res.ok) throw new Error(`Pollution hotspots HTTP ${res.status}`);
      data = await res.json();
      // Most recent / saved values now; the live POST upgrades them via MAIN_BODCOD_EVENT.
      await loadBodCodPixels().catch(() => {});
      applyMainBodCod();
      build(data.hotspots || []);
      return data;
    })().catch((err) => {
      loadPromise = null;
      throw err;
    });
    return loadPromise;
  }

  function setVisible(on) { group.visible = !!on; }

  function setSelected(idOrRank) {
    const match = nodes.find((n) => n.userData.hotspot?.id === idOrRank || n.userData.hotspot?.rank === idOrRank);
    selectedId = match?.userData.hotspot?.id ?? selectedId;
    for (const n of nodes) {
      const h = n.userData.hotspot;
      const on = !!(h && (h.id === idOrRank || h.rank === idOrRank));
      const parts = n.userData.parts;
      n.scale.setScalar(on ? 1 : 0.62);
      if (!parts) continue;
      const sev = new THREE.Color(h?.color || "#E53935");
      parts.outer.material.color.set(on ? 0xffd600 : sev);
      parts.outer.material.opacity = on ? 0.4 : 0.22;
      parts.mid.material.color.set(on ? 0xe53935 : sev);
      parts.mid.material.opacity = on ? 0.92 : 0.4;
      parts.edge.material.color.set(on ? 0xffd600 : sev);
      parts.edge.material.opacity = on ? 0.9 : 0.2;
      parts.pinMat.color.set(on ? 0xffd600 : sev);
      parts.card.visible = on;
      for (const label of n.userData.neighborhoodLabels || []) label.element.hidden = !on;
    }
  }

  const projectedStation = new THREE.Vector3();
  function updateLabels(camera) {
    const selected = nodes.find((n) => n.userData.hotspot?.id === selectedId);
    const labels = selected?.userData.neighborhoodLabels || [];
    const visible = !!(
      camera &&
      group.visible &&
      selected?.userData.parts?.card.visible &&
      !state.cinematicActive &&
      labels.length
    );
    calloutLayer.hidden = !visible;
    if (!visible) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    projectedStation
      .set(selected.position.x, selected.position.y + 3.35, selected.position.z)
      .project(camera);
    const hotspotX = (projectedStation.x * 0.5 + 0.5) * width;
    const hotspotY = (1 - (projectedStation.y * 0.5 + 0.5)) * height;
    const nearestBySide = { left: null, right: null };
    const screenPoints = new Map();
    for (const label of labels) {
      projectedStation.copy(label.world).project(camera);
      const x = (projectedStation.x * 0.5 + 0.5) * width;
      const y = (1 - (projectedStation.y * 0.5 + 0.5)) * height;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const side = x < hotspotX ? "left" : "right";
      screenPoints.set(label, { x, y, side });
      if (!nearestBySide[side] || label.distance < nearestBySide[side].distance) {
        nearestBySide[side] = label;
      }
    }

    const shownLabels = Object.values(nearestBySide).filter(Boolean);
    for (const label of [...labels].sort((a, b) => a.distance - b.distance)) {
      if (shownLabels.length >= 2) break;
      if (!shownLabels.includes(label) && screenPoints.has(label)) shownLabels.push(label);
    }

    let shown = 0;
    const sideCounts = { left: 0, right: 0 };
    for (const label of labels) {
      const point = screenPoints.get(label);
      const side = point?.side;
      const callout = label.element;
      const onSide = side && shownLabels.includes(label);
      callout.hidden = !onSide;
      if (!onSide) continue;

      const { x, y } = point;
      const cameraDistance = camera.position.distanceTo(label.world);
      const zoomOut = Math.max(0, Math.min(1, (cameraDistance - 1200) / 6800));
      const scale = 1 - zoomOut * 0.32;
      const halfWidth = (callout.offsetWidth * scale) / 2;
      const halfHeight = (callout.offsetHeight * scale) / 2;
      const offscreen = x < 0 || x > width || y < 0 || y > height;
      const desiredX = offscreen
        ? side === "left" ? hotspotX - halfWidth - 30 : hotspotX + halfWidth + 30
        : x;
      const stackIndex = sideCounts[side]++;
      const desiredY = offscreen ? hotspotY + stackIndex * 52 : y;
      const clampedX = Math.max(halfWidth + 28, Math.min(width - halfWidth - 28, desiredX));
      const clampedY = Math.max(halfHeight + 8, Math.min(height - halfHeight - 8, desiredY));
      const needsClamp =
        offscreen ||
        x < halfWidth + 8 ||
        x > width - halfWidth - 8 ||
        y < halfHeight + 8 ||
        y > height - halfHeight - 8;
      callout.classList.toggle("hotspot-neighborhood-label--left", side === "left");
      callout.classList.toggle("hotspot-neighborhood-label--right", side === "right");
      callout.classList.toggle("hotspot-neighborhood-label--offscreen", offscreen);
      callout.setAttribute(
        "aria-label",
        `${side === "left" ? "Left" : "Right"}: ${label.name}, ${formatNeighborhoodDistance(label.distance)}`,
      );
      callout.querySelector(".hotspot-neighborhood-label__arrow").textContent = side === "left" ? "←" : "→";
      callout.style.left = `${needsClamp ? clampedX : x}px`;
      callout.style.top = `${needsClamp ? clampedY : y}px`;
      callout.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      shown++;
    }
    calloutLayer.hidden = shown === 0;
  }

  function focusHotspot(idOrRank, opts = {}) {
    const node = nodes.find((n) => n.userData.hotspot?.id === idOrRank || n.userData.hotspot?.rank === idOrRank);
    const h = node?.userData?.hotspot;
    if (!h || !node) return null;
    setSelected(h.id);
    const x = node.position.x;
    const z = node.position.z;
    const y = node.position.y;
    const toP = { x: x + 28, y: y + 32, z: z + 36 };
    const toL = { x, y, z };
    try {
      window.__MM_SCENE__?.startGarbageFlight?.(toP, toL, { dur: (opts.durMs ?? 900) / 1000, fov: 48 });
    } catch (err) {
      console.warn("[pollution-hotspot] camera", err?.message || err);
    }
    const meters = Number.isFinite(h.chainageMeters) ? h.chainageMeters : null;
    if (meters != null) {
      state.selectedChainageMeters = Math.round(meters / 10) * 10;
      document.dispatchEvent(new CustomEvent("chainage-select", {
        detail: { meters, focus: false, fromPollutionHotspot: true, label: h.chainageLabel, lon: h.lon, lat: h.lat },
      }));
    }
    document.dispatchEvent(new CustomEvent("pollution-hotspot-select", {
      detail: {
        id: h.id,
        rank: h.rank,
        name: h.name,
        lon: h.lon,
        lat: h.lat,
        meters,
        bod: Number.isFinite(h.maxBod) ? h.maxBod : null,
        cod: Number.isFinite(h.maxCod) ? h.maxCod : null,
        bodCodSource: h.bodCodSource || null,
        bodCodSourceLabel: h.bodCodSourceLabel || "",
        eutrophication: h.eutrophication || null,
        nitrogen: h.nitrogen || null,
        coliform: h.coliform || null,
        composite: h.composite,
        severity: h.severity || h.shadeLabel,
        color: h.color,
        contributingLayers: h.contributingLayers || h.layersPresent,
        provenance: h.provenance || [],
        observationDate: h.observationDate || null,
        dataQuality: h.dataQuality || null,
      },
    }));
    const paintStation = () => {
      const station = document.querySelector("#chainage-step-station");
      if (station && h.chainageLabel) station.textContent = h.chainageLabel;
    };
    paintStation();
    requestAnimationFrame(paintStation);
    return { hotspot: h, x, z };
  }

  group.userData = {
    ensureLoaded,
    setVisible,
    setSelected,
    updateLabels,
    focusHotspot,
    getData: () => data,
    getHotspots: () => data?.hotspots || [],
    clear,
  };
  return group;
}
