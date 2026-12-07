// Loading-phase CSS cycle: click Skip, then sample the visible slide for ~14 s. node scratch/_verify_ticker_cycle.mjs <outDir>
import { chromium } from "playwright";
const b = await chromium.launch({ channel: "msedge", headless: true });
const p = await b.newPage({ viewport: { width: 1600, height: 900 } });
await p.goto("http://localhost:5185/", { waitUntil: "domcontentloaded", timeout: 180000 });
await p.waitForSelector(".module-ticker", { timeout: 60000 });
await p.waitForTimeout(1000);
await p.evaluate(() => [...document.querySelectorAll("button")].find((x) => /skip intro/i.test(x.getAttribute("aria-label") || ""))?.click());
await p.waitForSelector(".module-ticker.is-cycle", { timeout: 20000 });
const seen = [];
const t0 = Date.now();
let shot = false;
while (Date.now() - t0 < 40000) {
  const r = await p.evaluate(() => {
    const t = document.querySelector(".module-ticker.is-cycle");
    if (!t) return { gone: true };
    const vis = [...t.querySelectorAll(".module-ticker__slide")].map((s) => ({ n: s.querySelector(".module-ticker__cname").textContent, o: +getComputedStyle(s).opacity })).filter((x) => x.o > 0.9);
    return { name: vis[0]?.n };
  });
  if (r.gone) { seen.push("(ticker removed)"); break; }
  if (r.name && !String(seen.at(-1)).startsWith(r.name)) {
    seen.push(r.name + " @" + ((Date.now() - t0) / 1000).toFixed(1) + "s");
    if (!shot && seen.length === 3) { shot = true; await p.waitForTimeout(300); await p.screenshot({ path: `${process.argv[2]}/cycle.png`, timeout: 60000 }).catch(() => {}); }
  }
  await p.waitForTimeout(80);
}
console.log(seen.join(" → "));
await b.close();
