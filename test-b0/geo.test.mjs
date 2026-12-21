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

test("FakeGeo and NoGeo have start/stop (the port's load hooks) that do nothing", async () => {
  await NoGeo.start(); NoGeo.stop();
  const f = FakeGeo({}); await f.start(); f.stop();
});

// final fix wave I2: a fake fs whose reads are async only (no statSync,
// no readFileSync: a sync read would throw), a fake Reader that records
// what it was built from, and a clock whose timers the test fires by hand
function rig({ exists = true, mtime = 1000, recheckMs = 100 } = {}) {
  const st = { exists, mtime, reads: 0, readers: [], logs: [], lookups: [], timers: [] };
  const sync = () => { throw new Error("a sync disk read"); };
  const fs = {
    statSync: sync, readFileSync: sync,
    promises: {
      stat: async () => {
        if (!st.exists) throw Object.assign(new Error("ENOENT"), { code: "ENOENT" });
        return { mtimeMs: st.mtime };
      },
      readFile: async () => { st.reads++; return Buffer.from("db" + st.mtime); },
    },
  };
  class Reader {
    constructor(buf) { this.buf = buf; st.readers.push(this); }
    get(ip) { st.lookups.push(ip); return { country: { iso_code: "BG" }, city: { names: { en: "Sofia" } } }; }
  }
  const clock = {
    now: () => 0,
    setTimeout: (fn, ms) => { const t = { fn, ms, on: true }; st.timers.push(t); return t; },
    clearTimeout: (t) => { if (t) t.on = false; },
  };
  const geo = DbipGeo({ path: "/x/geo.mmdb", fs, clock, Reader, recheckMs, log: (l) => st.logs.push(l) });
  // the next live recheck timer: fired, then its reload awaited
  const tick = async () => {
    const t = st.timers.filter((x) => x.on).at(-1);
    assert.ok(t, "a recheck timer is set");
    assert.equal(t.ms, recheckMs);
    t.on = false;
    await t.fn();
    await new Promise((r) => setImmediate(r));
  };
  return { st, geo, tick };
}

test("DbipGeo: before start (or before its load is done) lookup is null and touches no disk", async () => {
  const { st, geo } = rig();
  assert.equal(geo.lookup("1.2.3.4"), null);
  const p = geo.start();
  assert.equal(geo.lookup("1.2.3.4"), null, "the load is not done yet");
  await p;
  assert.equal(st.reads, 1);
  assert.deepEqual(geo.lookup("1.2.3.4"), { country: "BG", city: "Sofia" });
  assert.equal(st.reads, 1, "lookup never reads");
  geo.stop();
});

test("DbipGeo maps country.iso_code and city.names.en", async () => {
  const { geo } = rig();
  await geo.start();
  assert.deepEqual(geo.lookup("1.2.3.4"), { country: "BG", city: "Sofia" });
  geo.stop();
});

test("DbipGeo strips ::ffff: before the lookup", async () => {
  const { st, geo } = rig();
  await geo.start();
  geo.lookup("::ffff:1.2.3.4");
  assert.deepEqual(st.lookups, ["1.2.3.4"]);
  geo.stop();
});

test("DbipGeo: an unknown address (no record) is null; a record with no city keeps the country", async () => {
  const { st, geo } = rig();
  await geo.start();
  st.readers[0].get = () => null;
  assert.equal(geo.lookup("1.1.1.1"), null);
  st.readers[0].get = () => ({ country: { iso_code: "DE" } });
  assert.deepEqual(geo.lookup("1.1.1.1"), { country: "DE", city: "" });
  st.readers[0].get = () => { throw new Error("bad ip"); };
  assert.equal(geo.lookup("nonsense"), null);
  geo.stop();
});

test("DbipGeo: a missing file is null with exactly one log line, and no IP in it", async () => {
  const { st, geo, tick } = rig({ exists: false });
  await geo.start();
  assert.equal(geo.lookup("203.0.113.77"), null);
  await tick();
  assert.equal(geo.lookup("203.0.113.77"), null);
  assert.equal(st.logs.length, 1);
  assert.doesNotMatch(st.logs[0], /203|113|77/);
  geo.stop();
});

test("DbipGeo: a bad file (Reader throws) is null with one log line", async () => {
  const fs = { promises: { stat: async () => ({ mtimeMs: 1 }), readFile: async () => Buffer.from("x") } };
  const logs = [];
  const clock = { now: () => 0, setTimeout: () => ({}), clearTimeout() {} };
  const geo = DbipGeo({ path: "/p", fs, clock, Reader: class { constructor() { throw new Error("corrupt"); } }, recheckMs: 10, log: (l) => logs.push(l) });
  await geo.start();
  assert.equal(geo.lookup("1.2.3.4"), null);
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs[0], /1\.2\.3/);
  geo.stop();
});

test("DbipGeo: the recheck timer reopens a changed file and swaps the reader; the same mtime is not reread", async () => {
  const { st, geo, tick } = rig({ recheckMs: 100 });
  await geo.start();
  assert.equal(st.readers.length, 1);
  await tick();                      // the same mtime: nothing read
  assert.equal(st.reads, 1);
  st.mtime = 2000;
  await tick();                      // changed: a new Reader takes over
  assert.equal(st.readers.length, 2);
  assert.equal(st.reads, 2);
  assert.equal(geo.lookup("1.2.3.4").country, "BG");
  geo.stop();
  assert.equal(st.timers.filter((t) => t.on).length, 0, "stop clears the timer");
});

test("DbipGeo: a file that appears later is picked up at the next recheck", async () => {
  const { st, geo, tick } = rig({ exists: false, recheckMs: 100 });
  await geo.start();
  assert.equal(geo.lookup("1.2.3.4"), null);
  st.exists = true;
  await tick();
  assert.deepEqual(geo.lookup("1.2.3.4"), { country: "BG", city: "Sofia" });
  geo.stop();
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

test("DbipGeo: when a recheck fails but a reader is loaded, the old reader stays; one log line, no IP", async () => {
  const { st, geo, tick } = rig({ recheckMs: 100 });
  await geo.start();
  assert.deepEqual(geo.lookup("198.51.100.9"), { country: "BG", city: "Sofia" });
  st.exists = false;
  await tick();
  assert.deepEqual(geo.lookup("198.51.100.9"), { country: "BG", city: "Sofia" });
  await tick();
  assert.equal(st.logs.length, 1);
  assert.doesNotMatch(st.logs[0], /198|51|100|9/);
  st.exists = true; st.mtime = 5000;   // recovers on the new file
  await tick();
  assert.equal(st.readers.length, 2);
  geo.stop();
});

test("updateGeo: the byte limit defaults to GEO_MAX_BYTES and a payload within a given limit passes", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../tools/geo-update.cjs", import.meta.url), "utf8");
  assert.match(src, /maxBytes = N\.GEO_MAX_BYTES/);
  const { args } = upRig({ responses: [200] });
  args.maxBytes = 1024;
  assert.equal((await updateGeo(args)).status, "updated");
});
