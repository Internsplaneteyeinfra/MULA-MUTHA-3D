// Browser verification of ?build=1 (no mode param). node scratch/_verify_build_seq.mjs
import { chromium } from "playwright";
import { blockHmr } from "./_vite_stub.mjs";
const OUT = "scratch/screenshots/river-eye-build-sequence-fixed";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await blockHmr(p);
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
const shot = async (name) => p.screenshot({ path: `${OUT}/${name}.png`, timeout: 120000 }).then(() => log("shot", name)).catch((e) => log("shot FAIL", name, String(e).slice(0, 80)));
const state = () => p.evaluate(() => ({
  cap: document.querySelector(".build-seq__cap")?.textContent || null,
  playing: !!window.__MM_SCENE__?.isBuildSequencePlaying?.(),
  hudOpacity: document.getElementById("ui-root")?.style.opacity,
  film: !!document.querySelector(".landing-film-video, #landing-root[style*='block']"),
}));

await p.goto("http://localhost:5185/?build=1", { waitUntil: "domcontentloaded" });
log("loaded ?build=1");
await p.waitForFunction(() => window.__MM_SCENE__?.isBuildSequencePlaying?.(), null, { timeout: 500000, polling: 1000 });
log("AUTOSTART ok", JSON.stringify(await state()));

const stages = [
  ["01-opening-river-title", "Mula–Mutha River · Pune", 4000],
  ["02-buildings-rise", "Building the city", 9000],
  ["03-trees-grow", "The riverbank comes alive", 8000],
  ["04-bridge-construction", "Connecting the river", 9000],
  ["05-bathymetry", "The river comes alive", 7000],
  ["06-pollution-detection", "River intelligence · pollution detection", 14000],
];
for (const [name, cap, wait] of stages) {
  await p.waitForFunction((c) => document.querySelector(".build-seq__cap")?.textContent === c, cap, { timeout: 500000, polling: 500 })
    .catch(() => log("NOT REACHED", cap));
  await p.waitForTimeout(wait);
  await shot(name);
  log(name, JSON.stringify(await state()));
}
await p.waitForFunction(() => document.querySelector(".build-seq__title.is-final"), null, { timeout: 500000, polling: 500 }).catch(() => log("no finale"));
await p.waitForTimeout(9000);
await shot("07-final-overview");
await p.waitForFunction(() => !window.__MM_SCENE__.isBuildSequencePlaying(), null, { timeout: 600000, polling: 1000 }).catch(() => log("still playing"));
await p.waitForTimeout(1500);
log("ENDED", JSON.stringify(await state()), "overlay:", await p.evaluate(() => !!document.querySelector(".build-seq")));
await shot("08-hud-restored");


// Normal app: no autostart
const p2 = await b.newPage({ viewport: { width: 1280, height: 720 } });
await blockHmr(p2);
await p.close();
await p2.goto("http://localhost:5185/", { waitUntil: "domcontentloaded", timeout: 180000 });
await p2.waitForTimeout(20000);
log("NORMAL / : film mounted:", await p2.evaluate(() => getComputedStyle(document.getElementById("landing-root")).display !== "none"), "build overlay:", await p2.evaluate(() => !!document.querySelector(".build-seq")));
await p2.goto("http://localhost:5185/?mode=gis", { waitUntil: "domcontentloaded", timeout: 180000 });
await p2.waitForFunction(() => typeof window.__MM_SCENE__?.playBuildSequence === "function", null, { timeout: 500000 });
await p2.waitForTimeout(6000);
log("NORMAL (no build param) playing:", await p2.evaluate(() => window.__MM_SCENE__.isBuildSequencePlaying()), "overlay:", await p2.evaluate(() => !!document.querySelector(".build-seq")));
log("page errors:", errors.length ? errors.join(" | ") : "none");
await b.close();
