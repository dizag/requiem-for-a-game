// player-exports.test.mjs — players-admin Task 7: the player sections of
// GET /export (directory and bans from memory, visits through
// visitRecord.since), tools/export-visits.cjs (appends the visits to a
// monthly JSONL file, moves its cursor only after the append is synced,
// dedupes by visit id), tools/import-visits.cjs (idempotent by visit id)
// and import-db's directory/bans sections. No network: HttpRoutes is
// driven with fake req/res, the tools get a fake fetch.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { HttpRoutes } = require("../server/http/routes.cjs");
const { openStore } = require("../relay-store.cjs");
const { playerExports } = require("../server/players/player-exports.cjs");
const { memoryVisitRecord } = require("../server/players/visit-record.cjs");
const { visitId } = require("../server/players/visit-keys.cjs");
const { exportVisits, EXIT } = require("../tools/export-visits.cjs");
const { importVisits } = require("../tools/import-visits.cjs");
const N = require("../src/config/relay-numbers.cjs");
const { dailyBudget } = require("../server/store/daily-budget.cjs");

const PASS = "t7-throwaway";
const basic = (pass) => "Basic " + Buffer.from("admin:" + pass, "utf8").toString("base64");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pac-t7-"));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const tmp = (name) => path.join(dir, (n++) + "-" + name);

const visit = (pid, start, end, tab = "tabA") =>
  ({ pid, kind: "guest", nick: "", ip: "10.0.0.1", country: "", city: "", start, end, ms: end - start, tab });

const ROWS = [["p2", { nick: "B", kind: "guest" }], ["p1", { nick: "A", kind: "account" }], ["p3", { nick: "C", kind: "guest" }]];
const fakeDirectory = () => ({ rows: () => ROWS.map(([pid, row]) => ({ pid, ...row })) });
const BANS = [{ id: "b2", pid: "p2", ip: null, until: null, at: 2 }, { id: "b1", pid: null, ip: "1.2.3.4", until: 9, at: 1 }];
const fakeBans = () => ({ list: () => BANS.map((b) => ({ ...b })) });

async function visitsWith(list) {
  const rec = memoryVisitRecord();
  for (const v of list) await rec.append(v);
  return rec;
}

// ---- HttpRoutes without a socket: handle(req, res) with fakes
function routesOver(sections) {
  return new HttpRoutes({ root: dir, debugOpen: true, pass: PASS, store: openStore(), sections,
                          rooms: { values: () => [], get: () => null, rooms: new Map() },
                          records: {}, conquests: {}, lockstep: {}, homes: { grid: null },
                          archive: { list: () => [] }, tagOf: (c) => c, mime: {}, fs, clock: { now: () => 0 } });
}
function call(routes, url, auth) {
  return new Promise((resolve) => {
    const res = { status: 0, body: "",
      writeHead(s) { this.status = s; },
      end(b = "") { this.body = String(b); resolve({ status: this.status, json: () => JSON.parse(this.body) }); } };
    routes.handle({ method: "GET", url, headers: auth ? { authorization: auth } : {} }, res);
  });
}

test("/export?section=directory without the password is 401; with it, the rows sorted by pid", async () => {
  const routes = routesOver(playerExports({ directory: fakeDirectory(), bans: fakeBans(), visits: memoryVisitRecord() }));
  assert.equal((await call(routes, "/export?section=directory")).status, 401);
  assert.equal((await call(routes, "/export?section=directory", basic("nope"))).status, 401);
  const ok = await call(routes, "/export?section=directory", basic(PASS));
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json(), { items: [["p1", { nick: "A", kind: "account" }], ["p2", { nick: "B", kind: "guest" }],
                                        ["p3", { nick: "C", kind: "guest" }]], next: null });
  const p1 = (await call(routes, "/export?section=directory&limit=2", basic(PASS))).json();
  assert.deepEqual(p1.items.map(([k]) => k), ["p1", "p2"]);
  assert.equal(p1.next, "p2");
  const p2 = (await call(routes, "/export?section=directory&limit=2&after=p2", basic(PASS))).json();
  assert.deepEqual(p2, { items: [["p3", { nick: "C", kind: "guest" }]], next: null });
});

test("/export?section=bans pages the bans by id; the store's sections still answer; unknown is 400", async () => {
  const routes = routesOver(playerExports({ directory: fakeDirectory(), bans: fakeBans(), visits: memoryVisitRecord() }));
  const bans = (await call(routes, "/export?section=bans", basic(PASS))).json();
  assert.deepEqual(bans.items.map(([k]) => k), ["b1", "b2"]);
  assert.deepEqual(bans.items[0][1], BANS[1]);
  assert.equal((await call(routes, "/export?section=squares", basic(PASS))).status, 200);
  assert.equal((await call(routes, "/export?section=nope", basic(PASS))).status, 400);
  assert.equal((await call(routes, "/export?section=directory&limit=0", basic(PASS))).status, 400);
  assert.equal((await call(routes, "/export?section=__proto__", basic(PASS))).status, 400);
});

test("/export?section=visits&since=X gives only visits with end > X, by end then id, with a composite next", async () => {
  const visits = await visitsWith([visit("p1", 10, 100), visit("p2", 20, 200), visit("p3", 30, 300), visit("p4", 5, 50)]);
  const routes = routesOver(playerExports({ directory: fakeDirectory(), bans: fakeBans(), visits }));
  assert.equal((await call(routes, "/export?section=visits&since=0")).status, 401);
  const all = (await call(routes, "/export?section=visits&since=100", basic(PASS))).json();
  assert.deepEqual(all.items.map(([, v]) => v.end), [200, 300]);
  assert.equal(all.items[0][0], visitId(visit("p2", 20, 200)));
  assert.equal(all.items[0][1].pid, "p2");
  assert.equal(all.next, null);
  const first = (await call(routes, "/export?section=visits&since=0&limit=2", basic(PASS))).json();
  assert.deepEqual(first.items.map(([, v]) => v.end), [50, 100]);
  assert.equal(first.next, "100|" + visitId(visit("p1", 10, 100)));
  const rest = (await call(routes, "/export?section=visits&since=0&limit=2&after=" + encodeURIComponent(first.next),
                           basic(PASS))).json();
  assert.deepEqual(rest.items.map(([, v]) => v.end), [200, 300]);
  assert.equal((await call(routes, "/export?section=visits&since=abc", basic(PASS))).status, 400);
});

// ---- export-visits with a fake fetch over the same routes
function fakeFetch(routes, { failAt = -1 } = {}) {
  const seen = [];
  const fetchFn = async (u, { headers }) => {
    const url = String(u).replace(/^https?:\/\/[^/]+/, "");
    seen.push(url);
    if (seen.length - 1 === failAt) return { status: 500, json: async () => ({}) };
    const r = await call(routes, url, headers.authorization);
    return { status: r.status, json: async () => r.json() };
  };
  return { fetchFn, seen };
}
const lines = (file) => fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const runExport = (fetchFn, cursor, out) => exportVisits({ argv: ["--url", "http://relay:8766", "--cursor", cursor, "--out", out],
                                                           env: { PAC_ADMIN_PASS: PASS }, fs, fetchFn, log: () => {} });

test("export-visits appends the visits and moves the cursor to the largest end; a second run adds nothing", async () => {
  const visits = await visitsWith([visit("p1", 10, 100), visit("p2", 20, 200), visit("p3", 30, 300)]);
  const routes = routesOver(playerExports({ directory: fakeDirectory(), bans: fakeBans(), visits }));
  const cursor = tmp("visits.since"), out = tmp("visits-2026-12.jsonl");
  const { fetchFn, seen } = fakeFetch(routes);
  await runExport(fetchFn, cursor, out);
  assert.deepEqual(lines(out).map(([id]) => id), [100, 200, 300].map((e, i) => visitId(visit("p" + (i + 1), e / 10, e))));
  assert.equal(lines(out)[0][1].end, 100);
  assert.equal(fs.readFileSync(cursor, "utf8").trim(), "300");
  assert.ok(seen[0].includes("section=visits") && seen[0].includes("since=0"));
  assert.ok(seen.every((u) => !u.includes(PASS)), "the password is never in a URL");
  // the same cursor again (and a late visit inside the re-read window): only the new one is added
  const late = 300 - N.PLAYERS_FLUSH_MS;   // ended before the cursor, written late
  await visits.append(visit("p9", 1, Math.max(late, 250)));
  const again = fakeFetch(routes);
  await runExport(again.fetchFn, cursor, out);
  const since = Math.max(0, 300 - N.VISITS_REREAD_MS);
  assert.ok(again.seen[0].includes("since=" + since));
  assert.equal(lines(out).length, 4);
  assert.equal(lines(out)[3][1].pid, "p9");
  assert.equal(new Set(lines(out).map(([id]) => id)).size, 4, "no visit id twice");
  await runExport(fakeFetch(routes).fetchFn, cursor, out);
  assert.equal(lines(out).length, 4, "a third run adds nothing");
  assert.equal(fs.readFileSync(cursor, "utf8").trim(), "300");
});

test("export-visits: a visit written up to a day late (end = cursor - 20 h) is still appended, once", async () => {
  const H = 3600000, T = 100 * 24 * H;
  const visits = await visitsWith([visit("p1", T - H, T)]);
  const routes = routesOver(playerExports({ directory: fakeDirectory(), bans: fakeBans(), visits }));
  const cursor = tmp("visits.since"), out = tmp("visits.jsonl");
  await runExport(fakeFetch(routes).fetchFn, cursor, out);
  assert.equal(fs.readFileSync(cursor, "utf8").trim(), String(T));
  // its account write was refused by a spent budget: it is stored the next day
  const late = visit("p2", T - 21 * H, T - 20 * H);
  await visits.append(late);
  const next = fakeFetch(routes);
  await runExport(next.fetchFn, cursor, out);
  assert.ok(next.seen[0].includes("since=" + (T - N.VISITS_REREAD_MS)));
  assert.deepEqual(lines(out).map(([id]) => id), [visitId(visit("p1", T - H, T)), visitId(late)]);
  await runExport(fakeFetch(routes).fetchFn, cursor, out);
  assert.equal(lines(out).length, 2, "appended once");
  assert.equal(fs.readFileSync(cursor, "utf8").trim(), String(T));
});

test("export-visits: a failed page leaves the cursor and the file unchanged", async () => {
  const list = [];
  for (let i = 1; i <= 5; i++) list.push(visit("p" + i, i, i * 1000));
  const routes = routesOver(playerExports({ directory: fakeDirectory(), bans: fakeBans(), visits: await visitsWith(list) }));
  const cursor = tmp("visits.since"), out = tmp("visits.jsonl");
  fs.writeFileSync(cursor, "0\n");
  fs.writeFileSync(out, JSON.stringify(["old", { end: 1 }]) + "\n");
  const before = fs.readFileSync(out, "utf8");
  // pages of 2 (limit=EXPORT_PAGE_MAX is larger, so page through a tiny cap)
  const { fetchFn } = fakeFetch(routes, { failAt: 1 });
  const small = async (u, o) => { const x = new URL(u); x.searchParams.set("limit", "2"); return fetchFn(x, o); };
  await assert.rejects(runExport(small, cursor, out), (e) => e.code === EXIT.HTTP);
  assert.equal(fs.readFileSync(out, "utf8"), before);
  assert.equal(fs.readFileSync(cursor, "utf8"), "0\n");
  // the same run without the failure pages all three and appends five
  await runExport(async (u, o) => { const x = new URL(u); x.searchParams.set("limit", "2"); return fakeFetch(routes).fetchFn(x, o); },
                  cursor, out);
  assert.equal(lines(out).length, 6);
  assert.equal(fs.readFileSync(cursor, "utf8").trim(), "5000");
});

test("export-visits: no password is exit 2 and nothing is fetched; a bad flag is refused", async () => {
  const seen = [];
  await assert.rejects(exportVisits({ argv: ["--url", "http://x", "--cursor", tmp("c"), "--out", tmp("o")], env: {}, fs,
                                      fetchFn: async (u) => { seen.push(u); }, log: () => {} }),
                       (e) => e.code === EXIT.NO_PASS && !e.message.includes(PASS));
  assert.equal(seen.length, 0);
  await assert.rejects(exportVisits({ argv: ["--url", "http://x", "--pass", PASS], env: {}, fs, fetchFn: async () => {} }),
                       (e) => e.code === EXIT.FAIL && !e.message.includes(PASS));
});

const ENV = { PAC_FIREBASE_PROJECT: "demo-t7" };
const importInto = (rec, budget, argv, log = () => {}) =>
  importVisits({ argv, env: ENV, fs, log, openTarget: () => ({ record: rec, budget }) });
const freshBudget = () => dailyBudget({ clock: { now: () => 0 }, log: () => {} });
// a line as export-visits writes it: [id, the stored visit (no tab token)]
const lineOf = (v) => { const { tab, ...stored } = v; return JSON.stringify([visitId(v), stored]); };

test("import-visits writes each line by its id, booked on the budget; a second run writes the same ids (idempotent)", async () => {
  const rec = memoryVisitRecord();
  const file = tmp("in.jsonl");
  const a = visit("p1", 10, 100), b = visit("p2", 20, 200);
  const stored = async () => (await rec.since(-1, null, 100)).items;
  fs.writeFileSync(file, [a, b, a].map(lineOf).join("\n") + "\n{torn");
  const out = [];
  const budget = freshBudget();
  await importInto(rec, budget, ["--in", file], (m) => out.push(m));
  assert.equal((await stored()).length, 0, "nothing without --confirm");
  await importInto(rec, budget, ["--in", file, "--confirm"], (m) => out.push(m));
  assert.deepEqual((await stored()).map((v) => v.id), [visitId(a), visitId(b)]);
  assert.equal(budget.used, 2);
  await importInto(rec, budget, ["--in", file, "--confirm"]);
  assert.deepEqual((await stored()).map((v) => v.id), [visitId(a), visitId(b)]);
  assert.ok(out.join("\n").includes("2 visits (1 torn lines skipped)"));
  assert.ok(!out.join("\n").includes("10.0.0.1"), "an IP is never printed");
});

test("import-visits: a refused budget stops it; no project is exit 2", async () => {
  const rec = memoryVisitRecord();
  const file = tmp("in2.jsonl");
  fs.writeFileSync(file, [visit("p1", 10, 100), visit("p2", 20, 200)].map(lineOf).join("\n") + "\n");
  let left = 1;
  const stingy = { take: () => left-- > 0 };
  await assert.rejects(importInto(rec, stingy, ["--in", file, "--confirm"]), (e) => e.code === 3);
  assert.equal((await rec.since(-1, null, 10)).items.length, 1);
  await assert.rejects(importVisits({ argv: ["--in", file, "--confirm"], env: {}, fs, log: () => {},
                                      openTarget: () => { throw new Error("opened"); } }), (e) => e.code === 2);
});

test("import-visits keeps the id of the line: a line whose id is not its visit's is refused", async () => {
  const rec = memoryVisitRecord();
  const file = tmp("bad.jsonl");
  fs.writeFileSync(file, JSON.stringify(["p1~000000000~x", visit("p1", 10, 100)]) + "\n");
  await assert.rejects(importInto(rec, freshBudget(), ["--in", file, "--confirm"]), /line 1/);
  assert.equal((await rec.since(-1, null, 10)).items.length, 0);
});
