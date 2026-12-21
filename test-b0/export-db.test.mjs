// export-db.test.mjs — containers-login Task 12 (goal 8, C5): GET /export
// (one page of store.exportPage, always behind the admin Basic auth, even
// with debugOpen) and tools/export-db.cjs (pages every section until next is
// null, writes {v:1, ...} through .tmp + rename; exit 0 ok, 2 no password,
// 3 http error). The relay here is HttpRoutes on a plain http server (port 0)
// over a memory store. The password is a throwaway test value, and every
// child gets a fresh temp HOME, so a real ~/.pacman-admin-pass is never read.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const http = require("http");
const fs = require("fs");
const { HttpRoutes } = require("../server/http/routes.cjs");
const { openStore } = require("../relay-store.cjs");
const { playerExports } = require("../server/players/player-exports.cjs");
const { memoryVisitRecord } = require("../server/players/visit-record.cjs");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const TOOL = path.join(ROOT, "tools", "export-db.cjs");
const PASS = "t12-export-throwaway";
const SECTIONS = ["squares", "records", "known", "wallets", "profiles"];

const servers = [];
const dirs = [];
after(() => {
  for (const s of servers) s.close();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});
const tmpDir = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "pac-export-")); dirs.push(d); return d; };
const basic = (pass) => "Basic " + Buffer.from("admin:" + pass, "utf8").toString("base64");

const profile = () => ({ lastSeen: 5, stats: { games: 1, wins: 0, deaths: 0, conquests: 0, defended: 0,
                                               transitsPaid: 0, transitsEarned: 0 },
                         history: [], achievements: [] });

// a relay with debugOpen on and the export route, over `store`; seen = the
// request urls
// players-admin T7: + the player sections (sections); rows/bans as given
async function serve(store, { rows = [], bans = [] } = {}) {
  const sections = playerExports({ directory: { rows: () => rows }, bans: { list: () => bans }, visits: memoryVisitRecord() });
  const routes = new HttpRoutes({ root: ROOT, debugOpen: true, pass: PASS, store, sections,
                                  rooms: { values: () => [], get: () => null, rooms: new Map() },
                                  records: {}, conquests: {}, lockstep: {}, homes: { grid: null },
                                  archive: { list: () => [] }, tagOf: (c) => c, mime: {}, fs,
                                  clock: { now: () => 0 } });
  const seen = [];
  const srv = http.createServer((req, res) => { seen.push(req.url); routes.handle(req, res); });
  servers.push(srv);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { url: "http://127.0.0.1:" + srv.address().port, seen };
}

async function seeded(squares) {
  const store = openStore();
  for (let i = 0; i < squares; i++) await store.putSquare({ x: i, y: i % 50, form: "f" + (i % 3) });
  await store.putRecord({ code: "MAZE-1", label: "Ann's" });
  await store.putKnown("p1", ["1,2", "3,4"]);
  await store.addPoints("p1", 7, "test", "r1");
  await store.putProfile("p1", profile());
  return store;
}

// the tool as a child: env = HOME (a fresh temp dir) + extra; no inherited pass
function runTool(args, extra) {
  const env = { ...process.env, HOME: tmpDir(), ...extra };
  for (const k of ["PAC_ADMIN_PASS", "PAC_ADMIN_PASS_FILE"]) if (!(k in extra)) delete env[k];
  return new Promise((res) => {
    const p = spawn(process.execPath, [TOOL, ...args], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (b) => { out += b; });
    p.stderr.on("data", (b) => { err += b; });
    p.on("close", (code) => res({ code, out, err, argv: [TOOL, ...args] }));
  });
}

// every section of a store, paged through, as {section: [[key, value]]}
async function dumpOf(store) {
  const all = {};
  for (const s of SECTIONS) {
    all[s] = [];
    let after = null;
    do {
      const p = await store.exportPage(s, after);
      all[s].push(...p.items);
      after = p.next;
    } while (after !== null);
  }
  return all;
}

test("/export without auth is 401 even with debugOpen", async () => {
  const { url } = await serve(await seeded(3));
  const none = await fetch(url + "/export?section=squares");
  assert.equal(none.status, 401);
  assert.equal(none.headers.get("www-authenticate"), 'Basic realm="pac-admin"');
  assert.deepEqual(await none.json(), { error: "unauthorized" });
  const wrong = await fetch(url + "/export?section=squares", { headers: { authorization: basic("nope") } });
  assert.equal(wrong.status, 401);
  // /debug stays open with debugOpen (only /export is always closed)
  assert.equal((await fetch(url + "/debug")).status, 200);
  const ok = await fetch(url + "/export?section=squares&limit=2", { headers: { authorization: basic(PASS) } });
  assert.equal(ok.status, 200);
  const page = await ok.json();
  assert.equal(page.items.length, 2);
  assert.equal(page.next, page.items[1][0]);
  const rest = await fetch(url + "/export?section=squares&after=" + encodeURIComponent(page.next),
                           { headers: { authorization: basic(PASS) } });
  assert.deepEqual((await rest.json()).next, null);
  const bad = await fetch(url + "/export?section=nope", { headers: { authorization: basic(PASS) } });
  assert.equal(bad.status, 400);
  const post = await fetch(url + "/export?section=squares", { method: "POST",
                                                              headers: { authorization: basic(PASS) } });
  assert.equal(post.status, 405);
});

test("export-db pages 2500 squares with limit 1000 and writes a file openStore loads equal", async () => {
  const store = await seeded(2500);
  const { url, seen } = await serve(store);
  const out = path.join(tmpDir(), "dump.json");
  const r = await runTool(["--url", url, "--out", out], { PAC_ADMIN_PASS: PASS });
  assert.equal(r.code, 0, r.err);
  const squarePages = seen.filter((u) => u.includes("section=squares"));
  assert.equal(squarePages.length, 3, "2500 squares at 1000 a page = 3 pages");
  assert.ok(squarePages.every((u) => u.includes("limit=1000")));
  assert.equal(fs.existsSync(out + ".tmp"), false);
  const file = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(file.v, 1);
  assert.equal(Object.keys(file.squares).length, 2500);
  const loaded = openStore({ path: out });
  assert.deepEqual(await dumpOf(loaded), await dumpOf(store));
  await loaded.close();
});

test("players-admin T7: export-db writes directory and bans when not empty, never visits", async () => {
  const rows = [{ pid: "p2", nick: "B", kind: "guest" }, { pid: "p1", nick: "A", kind: "account" }];
  const bans = [{ id: "b1", pid: "p2", ip: null, until: null, at: 1 }];
  const { url, seen } = await serve(await seeded(2), { rows, bans });
  const out = path.join(tmpDir(), "dump.json");
  const r = await runTool(["--url", url, "--out", out], { PAC_ADMIN_PASS: PASS });
  assert.equal(r.code, 0, r.err);
  const file = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.deepEqual(file.directory, { p1: { nick: "A", kind: "account" }, p2: { nick: "B", kind: "guest" } });
  assert.deepEqual(file.bans, { b1: bans[0] });
  assert.equal(file.visits, undefined);
  assert.ok(seen.every((u) => !u.includes("section=visits")));
  // empty: the sections are left out (as profiles, kits, ...)
  const { url: url2 } = await serve(await seeded(1));
  const out2 = path.join(tmpDir(), "dump2.json");
  assert.equal((await runTool(["--url", url2, "--out", out2], { PAC_ADMIN_PASS: PASS })).code, 0);
  const file2 = JSON.parse(fs.readFileSync(out2, "utf8"));
  assert.equal(file2.directory, undefined);
  assert.equal(file2.bans, undefined);
  // the file still loads as a store (the extra sections are ignored there)
  const loaded = openStore({ path: out });
  await loaded.loadAll();
  await loaded.close();
});

test("export-db refuses to run with no password, exit 2", async () => {
  const { url, seen } = await serve(await seeded(1));
  const out = path.join(tmpDir(), "dump.json");
  const r = await runTool(["--url", url, "--out", out], {});
  assert.equal(r.code, 2);
  assert.equal(seen.length, 0, "no request without a password");
  assert.equal(fs.existsSync(out), false);
});

test("export-db reads ~/.pacman-admin-pass, then PAC_ADMIN_PASS_FILE", async () => {
  const { url } = await serve(await seeded(1));
  const home = tmpDir();
  fs.writeFileSync(path.join(home, ".pacman-admin-pass"), PASS + "\n");
  const out1 = path.join(tmpDir(), "a.json");
  assert.equal((await runTool(["--url", url, "--out", out1], { HOME: home })).code, 0);
  const passFile = path.join(tmpDir(), "secret");
  fs.writeFileSync(passFile, PASS + "\n");
  const out2 = path.join(tmpDir(), "b.json");
  assert.equal((await runTool(["--url", url, "--out", out2], { PAC_ADMIN_PASS_FILE: passFile })).code, 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(out1, "utf8")), JSON.parse(fs.readFileSync(out2, "utf8")));
});

test("password never appears in argv or stdout", async () => {
  const { url, seen } = await serve(await seeded(2));
  const out = path.join(tmpDir(), "dump.json");
  const ok = await runTool(["--url", url, "--out", out], { PAC_ADMIN_PASS: PASS });
  assert.equal(ok.code, 0, ok.err);
  // a wrong password: an http error, exit 3, the file is not written
  const bad = await runTool(["--url", url, "--out", out + "2"], { PAC_ADMIN_PASS: PASS + "-wrong" });
  assert.equal(bad.code, 3);
  assert.equal(fs.existsSync(out + "2"), false);
  // an unreachable relay is an http error too
  const down = await runTool(["--url", "http://127.0.0.1:1", "--out", out + "3"], { PAC_ADMIN_PASS: PASS });
  assert.equal(down.code, 3);
  // the password is never an argument
  const arg = await runTool(["--url", url, "--out", out + "4", "--pass", PASS], {});
  assert.notEqual(arg.code, 0);
  assert.equal(fs.existsSync(out + "4"), false);
  for (const r of [ok, bad, down, arg]) {
    assert.ok(!r.out.includes("t12-export"), "stdout holds the password");
    assert.ok(!r.err.includes("t12-export"), "stderr holds the password");
  }
  for (const r of [ok, bad, down]) assert.ok(!r.argv.join(" ").includes(PASS));
  assert.ok(seen.every((u) => !u.includes("t12-export")), "the password is never in a URL");
});
