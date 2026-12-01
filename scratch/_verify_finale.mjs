import { chromium } from "playwright";
import { blockHmr } from "./_vite_stub.mjs";
const OUT = "scratch/screenshots/river-eye-build-sequence-fixed";
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await blockHmr(p);
await p.goto("http://localhost:5185/?build=1&buildFrom=39", { waitUntil: "domcontentloaded", timeout: 180000 });
await p.waitForFunction(() => window.__MM_SCENE__?.isBuildSequencePlaying?.(), null, { timeout: 500000, polling: 1000 });
log("started at 39 s");
// Wait until the 6.5 s overview flight has had time to complete in story time (~44 s)
await p.waitForFunction(() => {
  const c = window.__MM_SCENE__?.cameraSystem?.camera || null;
  return document.querySelector(".build-seq__title.is-final") && (!c || c.position.y > 400);
}, null, { timeout: 500000, polling: 1000 }).catch(() => log("camera never rose above 400"));
log("camera y", await p.evaluate(() => Math.round(window.__MM_SCENE__?.cameraSystem?.camera?.position?.y ?? NaN)));
await p.screenshot({ path: `${OUT}/07-final-overview.png`, timeout: 120000 });
log("shot 07-final-overview");
await p.waitForFunction(() => !window.__MM_SCENE__.isBuildSequencePlaying(), null, { timeout: 500000, polling: 1000 });
await p.waitForTimeout(2000);
await p.screenshot({ path: `${OUT}/08-hud-restored.png`, timeout: 120000 });
log("ended; hud opacity", await p.evaluate(() => document.getElementById("ui-root").style.opacity || "(default)"));
await b.close();
