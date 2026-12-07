// Pause the stored film at chosen times and capture the ticker over the footage. node scratch/_shot_module_ticker.mjs <outDir>
import { chromium } from "playwright";
const OUT = process.argv[2];
const b = await chromium.launch({ channel: "msedge", headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto("http://localhost:5185/", { waitUntil: "domcontentloaded", timeout: 180000 });
await p.waitForSelector(".module-ticker", { timeout: 60000 });
await p.waitForTimeout(1500);
for (const t of [2.2, 7.9, 22.6]) {
  await p.evaluate((x) => { const v = document.querySelector(".landing-film-video"); v.pause(); v.currentTime = x; }, t);
  await p.waitForTimeout(1600);
  const name = await p.evaluate(() => document.querySelector(".module-ticker__name.is-in")?.textContent);
  await p.screenshot({ path: `${OUT}/ticker-t${t}.png`, timeout: 120000 }).then(() => console.log("shot", t, name)).catch((e) => console.log("fail", t, e.message.slice(0, 50)));
}
await b.close();
