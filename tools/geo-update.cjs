// geo-update.cjs — fetch the DB-IP City Lite database (free, CC-BY 4.0, monthly).
//   node tools/geo-update.cjs --out <file>
// Downloads dbip-city-lite-YYYY-MM.mmdb.gz of the current UTC month (the previous
// month on a 404: the new file may not be out yet), gunzips it, writes <out>.tmp,
// proves a Reader can look up 1.1.1.1, then renames over <out>. A file younger than
// GEO_MAX_AGE_MS (25 days) is left alone. Any failure exits non-zero and keeps the old file.
// updateGeo() takes its fetch, fs, clock and Reader, so tests never touch the network.
"use strict";
const zlib = require("node:zlib");

const N = require("../src/config/relay-numbers.cjs");
const BASE = "https://download.db-ip.com/free/dbip-city-lite-";

// the download URL of the UTC month `back` months before `nowMs`
function urlFor(nowMs, back = 0) {
  const d = new Date(nowMs);
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + back, 1));
  return `${BASE}${m.getUTCFullYear()}-${String(m.getUTCMonth() + 1).padStart(2, "0")}.mmdb.gz`;
}

function isYoung(fs, out, nowMs) {
  try { return nowMs - fs.statSync(out).mtimeMs < N.GEO_MAX_AGE_MS; } catch { return false; }
}

// this month's file, else last month's on a 404; any other failure throws
async function download(fetchFn, nowMs) {
  for (const back of [0, -1]) {
    const res = await fetchFn(urlFor(nowMs, back), { redirect: "error", signal: AbortSignal.timeout(N.GEO_FETCH_MS) });
    if (res.ok) return Buffer.from(await res.arrayBuffer());
    if (res.status !== 404) throw new Error(`geo-update: download failed (HTTP ${res.status})`);
  }
  throw new Error("geo-update: no database for this or last month (404)");
}

// a usable database knows a country for a well-known address
const hasCountry = (rec) => !!(rec && rec.country && rec.country.iso_code);

async function updateGeo({ fetchFn, fs, clock, Reader, out, maxBytes = N.GEO_MAX_BYTES }) {
  const nowMs = clock.now();
  if (isYoung(fs, out, nowMs)) return { status: "fresh" };
  const buf = zlib.gunzipSync(await download(fetchFn, nowMs), { maxOutputLength: maxBytes });
  const tmp = out + ".tmp";
  try {
    fs.writeFileSync(tmp, buf);
    if (!hasCountry(new Reader(buf).get("1.1.1.1"))) throw new Error("no country for 1.1.1.1");
    fs.renameSync(tmp, out);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* nothing to remove */ }
    throw new Error(`geo-update: the downloaded file is not a usable database (${e.message})`);
  }
  return { status: "updated" };
}

// the CLI: a thin wrapper that wires the real parts
async function main(argv) {
  const i = argv.indexOf("--out");
  if (i < 0 || !argv[i + 1]) throw new Error("usage: geo-update.cjs --out <file>");
  const { Reader } = require("mmdb-lib");
  const r = await updateGeo({ fetchFn: fetch, fs: require("node:fs"), clock: { now: Date.now }, Reader, out: argv[i + 1] });
  console.log(`geo-update: ${r.status}`);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
}

module.exports = { updateGeo, urlFor };
