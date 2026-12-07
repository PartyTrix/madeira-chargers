// Writes data/status.json: how many plugs at each MOBI.E site are free right
// now, from the NAP "actual status" feed (refreshed by MOBI.E every few
// minutes). Run by .github/workflows/status.yml every 15 minutes; the file is
// only deployed, never committed, so git history stays clean.
// No dependencies: Node 20+.
//
//   node scripts/update-status.mjs              # download live feed
//   node scripts/update-status.mjs status.xml   # use a local file
//
// If the feed is down (MOBI.E sometimes answers HTTP 500 for a few minutes) and
// LIVE_STATUS_URL is set, it checks the status the site is serving now: while
// that is under MAX_DOWN_HOURS (default 2) old, it only warns, writes
// skip=true to $GITHUB_OUTPUT and exits 0, so the workflow skips the deploy
// without a failure email. After that it fails as before.
import { appendFile, readFile, writeFile } from "node:fs/promises";

const URL_STATUS = "https://pgm.mobie.pt/integration/nap/evActualStatus";
const OUT = new URL("../data/status.json", import.meta.url);

async function get(url) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { "User-Agent": "madeira-chargers (GitHub Actions)" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (e) {
      console.warn(`${url} attempt ${attempt}: ${e}`);
      if (attempt === 3) throw e;
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

// DATEX II status values -> free / busy / broken. unknown and planned are left out.
const KIND = { available: 0, charging: 1, occupied: 1, reserved: 1, outOfOrder: 2, inoperative: 2, blocked: 2, faulted: 2 };

async function feedDown(why) {
  const live = process.env.LIVE_STATUS_URL;
  const maxH = Number(process.env.MAX_DOWN_HOURS || 2);
  if (!live) { console.error(why); process.exit(1); }
  let time;
  try {
    const res = await fetch(live, { cache: "no-store" });
    if (res.ok) time = (await res.json()).time;
  } catch {}
  const ageH = (Date.now() - Date.parse(time)) / 3.6e6;
  if (!(ageH < maxH)) {
    console.error(`${why} The site's status is from ${time || "unknown"}: down for over ${maxH} h.`);
    process.exit(1);
  }
  console.log(`::warning::${why} Skipping this run; the site keeps its status from ${time} (${Math.round(ageH * 60)} min old).`);
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "skip=true\n");
  process.exit(0);
}

const file = process.argv[2];
let xml;
try {
  xml = file ? await readFile(file, "utf8") : await get(URL_STATUS);
} catch (e) {
  await feedDown(`MOBI.E status feed unavailable (${e.message}).`);
}
const time = xml.match(/<(?:\w+:)?publicationTime>([^<]+)</)?.[1] || new Date().toISOString();
const sites = {};
let points = 0;
const re = /<(\w+:)?refillPointStatus\b[^>]*>([\s\S]*?)<\/\1?refillPointStatus>/g;
for (const m of xml.matchAll(re)) {
  const p = m[2];
  const id = p.match(/\bid="([^"]+)"/)?.[1];
  const st = p.match(/<(?:\w+:)?status>(\w+)</)?.[1];
  if (!id || !(st in KIND)) continue;
  const code = id.replace(/-\d+$/, ""); // AMD-00051-1 -> AMD-00051, the site id on the map
  (sites[code] ||= [0, 0, 0])[KIND[st]]++;
  points++;
}
if (points < 1000) {
  await feedDown(`Only ${points} plugs with a status; not writing.`);
}
// [free, in use, out of order] per site.
await writeFile(OUT, JSON.stringify({ time, sites }) + "\n");
console.log(`Status at ${time}: ${points} plugs at ${Object.keys(sites).length} sites.`);
