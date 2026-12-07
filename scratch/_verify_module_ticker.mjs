// Ticker through the stored film and loading: order, on-screen time per name, errors. node scratch/_verify_module_ticker.mjs
import { chromium } from "playwright";
const b = await chromium.launch({ channel: "msedge", headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
await p.goto("http://localhost:5185/", { waitUntil: "domcontentloaded", timeout: 180000 });
await p.waitForSelector(".module-ticker", { timeout: 60000 });
const seen = [];
const t0 = Date.now();
while (Date.now() - t0 < 80000) {
  const s = await p.evaluate(() => ({ t: +(document.querySelector(".landing-film-video")?.currentTime ?? 0).toFixed(2), name: document.querySelector(".module-ticker__name.is-in")?.getAttribute("aria-label"), ended: !!document.querySelector(".film-hold-overlay"), gone: !document.querySelector(".module-ticker") }));
  if (s.gone) { seen.push({ ...s, at: Date.now() - t0, name: "(ticker removed — app open)" }); break; }
  if (!seen.length || seen.at(-1).name !== s.name) seen.push({ ...s, at: Date.now() - t0 });
  await p.waitForTimeout(100);
}
seen.forEach((s, i) => console.log(`${String(((seen[i + 1]?.at ?? s.at) - s.at) / 1000).slice(0, 4).padStart(4)}s  ${s.ended ? "LOADING" : "t=" + s.t}  ${s.name}`));
console.log("errors", JSON.stringify(errors));
await b.close();
