import { chromium } from "playwright";
const b = await chromium.launch({ headless: true });
const p = await b.newPage({ viewport: { width: 1854, height: 1039 } });
p.on("pageerror", (e) => console.log("PAGEERROR", String(e).slice(0, 200)));
await p.addInitScript(() => { window.__STAGE_LOG__ = []; window.addEventListener("rivereye-gis-stages", (e) => { const t = Math.round(performance.now() / 100) / 10; for (const s of e.detail) { const k = s.id + s.status; if (!window.__STAGE_LOG__.some((x) => x.k === k)) window.__STAGE_LOG__.push({ k, t, id: s.id, status: s.status, note: s.note }); } }); });
await p.goto(`http://localhost:5185/?boot=${Date.now()}`, { waitUntil: "domcontentloaded" });
await p.waitForSelector("[aria-label='Skip intro']", { timeout: 120000 }).catch(() => console.log("no skip button"));
await p.waitForTimeout(1500);
await p.evaluate(() => document.querySelector("[aria-label='Skip intro']")?.click());
let shots = 0;
for (let i = 0; i < 120; i++) {
  await p.waitForTimeout(1000);
  const has = await p.evaluate(() => !!document.querySelector(".film-build-stages"));
  if (has && shots < 1) {
    await p.screenshot({ path: `scratch/_boot${shots}.png`, timeout: 30000 }).catch(() => {});
    console.log("shot", shots, "at", i, "s", await p.evaluate(() => document.querySelector(".film-build-stages")?.innerText.replace(/\n+/g, " | ")));
    shots++;
  }
  const done = await p.evaluate(() => !document.querySelector(".film-build-status") && window.__MM_SCENE__);
  if (done && i > 5) { console.log("card gone at", i, "s"); break; }
}
console.log(JSON.stringify(await p.evaluate(() => window.__STAGE_LOG__.map(({ t, id, status, note }) => `${t}s ${id} ${status}${note ? " " + note : ""}`))));
await b.close();
