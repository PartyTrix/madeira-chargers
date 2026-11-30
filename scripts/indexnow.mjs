// Tells Bing (and other IndexNow engines: Yandex, Seznam, Naver) that a site's
// pages changed, so they recrawl soon instead of whenever they get round to it.
//
//   node scripts/indexnow.mjs madeirachargers.com chargeportugal.com fastchargefrance.com
//
// The key is public by design: the <key>.txt file at the repo root is
// deployed to every site and proves the ping comes from the site owner.
// URLs come from each live sitemap.xml. Never fails the workflow.
import { readdirSync, readFileSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const keyFile = readdirSync(root).find((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (!keyFile) { console.log("::warning::IndexNow: no key file"); process.exit(0); }
const key = readFileSync(root + keyFile, "utf8").trim();

for (const host of process.argv.slice(2)) {
  try {
    const keyOnSite = await fetch(`https://${host}/${keyFile}`).then((r) => (r.ok ? r.text() : ""));
    if (keyOnSite.trim() !== key) { console.log(`::warning::IndexNow ${host}: key file not live yet, skipped`); continue; }
    const sitemap = await fetch(`https://${host}/sitemap.xml`).then((r) => r.text());
    const urlList = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key, keyLocation: `https://${host}/${keyFile}`, urlList }),
    });
    console.log(`IndexNow ${host}: ${urlList.length} URL(s), HTTP ${res.status}`);
    if (!res.ok) console.log(`::warning::IndexNow ${host}: ${res.status} ${await res.text()}`);
  } catch (e) {
    console.log(`::warning::IndexNow ${host}: ${e.message}`);
  }
}
