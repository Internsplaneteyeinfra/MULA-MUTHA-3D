import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const dir = dirname(fileURLToPath(import.meta.url));
const jobs = [
  {
    html: resolve(dir, "01-rivereye-user-guide.html"),
    pdf: resolve(dir, "RIVEREYE_User_Guide_How_To_Use.pdf"),
  },
  {
    html: resolve(dir, "02-rivereye-components-meaning.html"),
    pdf: resolve(dir, "RIVEREYE_Components_Meaning_And_Reuse.pdf"),
  },
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const job of jobs) {
  await page.goto(pathToFileURL(job.html).href, { waitUntil: "networkidle" });
  await page.pdf({
    path: job.pdf,
    format: "A4",
    printBackground: true,
    margin: { top: "12mm", bottom: "12mm", left: "10mm", right: "10mm" },
  });
  console.log("wrote", job.pdf);
}
await browser.close();
