// geo.test.mjs — players-admin Task 6: GeoPort, DbipGeo, FakeGeo, NoGeo and the
// monthly update. No network and no real .mmdb: fetch, fs, clock and Reader are fakes
// (the update test gzips a few fake bytes with node:zlib; the fake Reader decides
// what counts as a valid file).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import zlib from "node:zlib";
const require = createRequire(import.meta.url);
const { checkPlace } = require("../server/geo/geo-port.cjs");
const { DbipGeo } = require("../server/geo/dbip-geo.cjs");
const { FakeGeo } = require("../server/geo/fake-geo.cjs");
const { NoGeo } = require("../server/geo/no-geo.cjs");
const { updateGeo, urlFor } = require("../tools/geo-update.cjs");
const N = require("../src/config/relay-numbers.cjs");

test("checkPlace: the port's contract", () => {
  assert.deepEqual(checkPlace({ country: "BG", city: "Sofia" }), { country: "BG", city: "Sofia" });
  assert.deepEqual(checkPlace({ country: "BG", city: "" }), { country: "BG", city: "" });
  for (const bad of [null, undefined, "BG", {}, { country: "BG" }, { country: 1, city: "x" }, { country: "", city: "x" }])
    assert.equal(checkPlace(bad), null);
});

test("FakeGeo and NoGeo obey the port", () => {
  const f = FakeGeo({ "1.2.3.4": { country: "BG", city: "Sofia" } });
  assert.deepEqual(f.lookup("1.2.3.4"), { country: "BG", city: "Sofia" });
  assert.equal(f.lookup("9.9.9.9"), null);
  assert.equal(NoGeo.lookup("1.2.3.4"), null);
});

// a fake fs with one file; a fake Reader that records what it was built from
function rig({ exists = true, mtime = 1000, recheckMs = 100 } = {}) {
  const st = { exists, mtime, reads: 0, readers: [], logs: [], now: 0, lookups: [] };
  const fs = {
    statSync() { if (!st.exists) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return { mtimeMs: st.mtime }; },
    readFileSync() { st.reads++; return Buffer.from("db" + st.mtime); },
  };
  class Reader {
    constructor(buf) { this.buf = buf; st.readers.push(this); }
    get(ip) { st.lookups.push(ip); return { country: { iso_code: "BG" }, city: { names: { en: "Sofia" } } }; }
  }
  const geo = DbipGeo({ path: "/x/geo.mmdb", fs, clock: { now: () => st.now }, Reader, recheckMs, log: (l) => st.logs.push(l) });
  return { st, geo };
}

test("DbipGeo maps country.iso_code and city.names.en", () => {
  const { geo } = rig();
  assert.deepEqual(geo.lookup("1.2.3.4"), { country: "BG", city: "Sofia" });
});

test("DbipGeo strips ::ffff: before the lookup", () => {
  const { st, geo } = rig();
  geo.lookup("::ffff:1.2.3.4");
  assert.deepEqual(st.lookups, ["1.2.3.4"]);
});

test("DbipGeo: an unknown address (no record) is null; a record with no city keeps the country", () => {
  const { st, geo } = rig();
  st.readers.length = 0;
  geo.lookup("1.1.1.1");
  st.readers[0].get = () => null;
  assert.equal(geo.lookup("1.1.1.1"), null);
  st.readers[0].get = () => ({ country: { iso_code: "DE" } });
  assert.deepEqual(geo.lookup("1.1.1.1"), { country: "DE", city: "" });
  st.readers[0].get = () => { throw new Error("bad ip"); };
  assert.equal(geo.lookup("nonsense"), null);
});

test("DbipGeo: a missing file is null with exactly one log line, and no IP in it", () => {
  const { st, geo } = rig({ exists: false });
  assert.equal(geo.lookup("203.0.113.77"), null);
  st.now += 1000;
  assert.equal(geo.lookup("203.0.113.77"), null);
  assert.equal(st.logs.length, 1);
  assert.doesNotMatch(st.logs[0], /203|113|77/);
});

test("DbipGeo: a bad file (Reader throws) is null with one log line", () => {
  const fs = { statSync: () => ({ mtimeMs: 1 }), readFileSync: () => Buffer.from("x") };
  const logs = [];
  const geo = DbipGeo({ path: "/p", fs, clock: { now: () => 0 }, Reader: class { constructor() { throw new Error("corrupt"); } }, recheckMs: 10, log: (l) => logs.push(l) });
  assert.equal(geo.lookup("1.2.3.4"), null);
  assert.equal(geo.lookup("1.2.3.4"), null);
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs[0], /1\.2\.3/);
});

test("DbipGeo: the mtime is re-checked only after recheckMs, then a changed mtime opens a new Reader", () => {
  const { st, geo } = rig({ recheckMs: 100 });
  geo.lookup("1.2.3.4");
  assert.equal(st.readers.length, 1);
  st.mtime = 2000;
  st.now = 50;                       // too early: no re-check
  geo.lookup("1.2.3.4");
  assert.equal(st.readers.length, 1);
  st.now = 100;                      // due: mtime changed
  geo.lookup("1.2.3.4");
  assert.equal(st.readers.length, 2);
  st.now = 300;                      // due, but the mtime is the same
  geo.lookup("1.2.3.4");
  assert.equal(st.readers.length, 2);
  assert.equal(st.reads, 2);
});

test("DbipGeo: a file that appears later is picked up at the next re-check", () => {
  const { st, geo } = rig({ exists: false, recheckMs: 100 });
  assert.equal(geo.lookup("1.2.3.4"), null);
  st.exists = true; st.now = 100;
  assert.deepEqual(geo.lookup("1.2.3.4"), { country: "BG", city: "Sofia" });
});

test("GEO_RECHECK_MS is a number in relay-numbers", () => {
  assert.equal(N.GEO_RECHECK_MS, 3600000);
});

// ---- updateGeo ----
const DAY = 86400000;
const MAX_AGE = N.GEO_MAX_AGE_MS;
function upRig({ responses, exists = false, age = 0, readerOk = true, now = Date.UTC(2026, 11, 21, 12) } = {}) {
  const st = { urls: [], files: new Map(), renames: [], removed: [], mtime: now - age };
  if (exists) st.files.set("/o/geo.mmdb", Buffer.from("old"));
  const fs = {
    statSync(p) { if (!st.files.has(p)) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); return { mtimeMs: st.mtime }; },
    writeFileSync(p, b) { st.files.set(p, b); },
    renameSync(p, q) { st.renames.push([p, q]); st.files.set(q, st.files.get(p)); st.files.delete(p); },
    unlinkSync(p) { st.removed.push(p); st.files.delete(p); },
  };
  const fetchFn = async (url, opts) => {
    st.urls.push(url); st.opts = opts;
    const r = responses.shift();
    return { ok: r === 200, status: r === 200 ? 200 : r, arrayBuffer: async () => { const g = zlib.gzipSync(Buffer.from("MMDB")); return g.buffer.slice(g.byteOffset, g.byteOffset + g.length); } };
  };
  class Reader {
    constructor(buf) { if (!readerOk) throw new Error("not an mmdb"); this.buf = buf; }
    get() { return st.rec === undefined ? { country: { iso_code: "AU" } } : st.rec; }
  }
  return { st, args: { fetchFn, fs, clock: { now: () => now }, Reader, out: "/o/geo.mmdb" } };
}

test("urlFor: the DB-IP City Lite file of a UTC month, January rolls to the old year", () => {
  assert.equal(urlFor(Date.UTC(2026, 11, 21)), "https://download.db-ip.com/free/dbip-city-lite-2026-12.mmdb.gz");
  assert.equal(urlFor(Date.UTC(2026, 0, 1), -1), "https://download.db-ip.com/free/dbip-city-lite-2025-12.mmdb.gz");
});

test("updateGeo: downloads, gunzips, checks, renames over out", async () => {
  const { st, args } = upRig({ responses: [200] });
  const r = await updateGeo(args);
  assert.equal(r.status, "updated");
  assert.deepEqual(st.urls, ["https://download.db-ip.com/free/dbip-city-lite-2026-12.mmdb.gz"]);
  assert.deepEqual(st.renames, [["/o/geo.mmdb.tmp", "/o/geo.mmdb"]]);
  assert.equal(st.files.get("/o/geo.mmdb").toString(), "MMDB");
  assert.equal(st.files.has("/o/geo.mmdb.tmp"), false);
});

test("updateGeo: a 404 for this month tries last month", async () => {
  const { st, args } = upRig({ responses: [404, 200] });
  const r = await updateGeo(args);
  assert.equal(r.status, "updated");
  assert.equal(st.urls.length, 2);
  assert.match(st.urls[1], /dbip-city-lite-2026-11\.mmdb\.gz$/);
});

test("updateGeo: 404 twice, or a server error, throws and keeps the old file", async () => {
  const a = upRig({ responses: [404, 404], exists: true, age: MAX_AGE + 15 * DAY });
  await assert.rejects(updateGeo(a.args));
  assert.equal(a.st.files.get("/o/geo.mmdb").toString(), "old");
  const b = upRig({ responses: [500], exists: true, age: MAX_AGE + 15 * DAY });
  await assert.rejects(updateGeo(b.args));
  assert.equal(b.st.urls.length, 1);
  assert.equal(b.st.renames.length, 0);
});

test("updateGeo: a bad file is not renamed, the old file stays, the tmp goes", async () => {
  const { st, args } = upRig({ responses: [200], exists: true, age: MAX_AGE + 15 * DAY, readerOk: false });
  await assert.rejects(updateGeo(args));
  assert.equal(st.renames.length, 0);
  assert.equal(st.files.get("/o/geo.mmdb").toString(), "old");
  assert.equal(st.files.has("/o/geo.mmdb.tmp"), false);
});

test("updateGeo: a file younger than GEO_MAX_AGE_MS means no fetch", async () => {
  const { st, args } = upRig({ responses: [], exists: true, age: MAX_AGE - 1 });
  const r = await updateGeo(args);
  assert.equal(r.status, "fresh");
  assert.equal(st.urls.length, 0);
});

test("updateGeo: a file GEO_MAX_AGE_MS old is replaced", async () => {
  const { st, args } = upRig({ responses: [200], exists: true, age: MAX_AGE });
  assert.equal((await updateGeo(args)).status, "updated");
  assert.equal(st.urls.length, 1);
});

test("updateGeo: a Reader that finds no country for 1.1.1.1 is a bad file: no rename, old file stays", async () => {
  for (const rec of [null, {}, { country: {} }]) {
    const { st, args } = upRig({ responses: [200], exists: true, age: MAX_AGE + DAY });
    st.rec = rec;
    await assert.rejects(updateGeo(args));
    assert.equal(st.renames.length, 0);
    assert.equal(st.files.get("/o/geo.mmdb").toString(), "old");
    assert.equal(st.files.has("/o/geo.mmdb.tmp"), false);
  }
});

test("updateGeo: a failed write removes the tmp and keeps the old file", async () => {
  const { st, args } = upRig({ responses: [200], exists: true, age: MAX_AGE + DAY });
  args.fs.writeFileSync = () => { throw new Error("ENOSPC"); };
  await assert.rejects(updateGeo(args));
  assert.deepEqual(st.removed, ["/o/geo.mmdb.tmp"]);
  assert.equal(st.files.get("/o/geo.mmdb").toString(), "old");
});

test("updateGeo: fetch refuses redirects and has a timeout signal; numbers come from config", async () => {
  const { st, args } = upRig({ responses: [200] });
  await updateGeo(args);
  assert.equal(st.opts.redirect, "error");
  assert.ok(st.opts.signal instanceof AbortSignal);
  assert.equal(N.GEO_FETCH_MS, 120000);
  assert.equal(N.GEO_MAX_BYTES, 268435456);
  assert.equal(N.GEO_MAX_AGE_MS, 2160000000);
});

test("updateGeo: a download that inflates past GEO_MAX_BYTES fails and keeps the old file", async () => {
  const { st, args } = upRig({ responses: [200], exists: true, age: MAX_AGE + DAY });
  args.maxBytes = 1024;
  const big = zlib.gzipSync(Buffer.alloc(2048));
  args.fetchFn = async () => ({ ok: true, status: 200, arrayBuffer: async () => big.buffer.slice(big.byteOffset, big.byteOffset + big.length) });
  await assert.rejects(updateGeo(args));
  assert.equal(st.renames.length, 0);
  assert.equal(st.files.get("/o/geo.mmdb").toString(), "old");
});

test("DbipGeo: when a re-check fails but a reader is loaded, the old reader stays; one log line, no IP", () => {
  const { st, geo } = rig({ recheckMs: 100 });
  assert.deepEqual(geo.lookup("198.51.100.9"), { country: "BG", city: "Sofia" });
  st.exists = false; st.now = 100;
  assert.deepEqual(geo.lookup("198.51.100.9"), { country: "BG", city: "Sofia" });
  st.now = 300;
  geo.lookup("198.51.100.9");
  assert.equal(st.logs.length, 1);
  assert.doesNotMatch(st.logs[0], /198|51|100|9/);
  st.exists = true; st.mtime = 5000; st.now = 500;   // recovers on the new file
  geo.lookup("198.51.100.9");
  assert.equal(st.readers.length, 2);
});

test("updateGeo: the byte limit defaults to GEO_MAX_BYTES and a payload within a given limit passes", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../tools/geo-update.cjs", import.meta.url), "utf8");
  assert.match(src, /maxBytes = N\.GEO_MAX_BYTES/);
  const { args } = upRig({ responses: [200] });
  args.maxBytes = 1024;
  assert.equal((await updateGeo(args)).status, "updated");
});
