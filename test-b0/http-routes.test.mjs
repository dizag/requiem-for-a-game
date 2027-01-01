// http-routes.test.mjs — SOLID split Task 12: HttpRoutes (/rooms,
// /room-map, /debug and /drop, the static files) on a plain http server
// (port 0) with a real RoomRegistry and fake records, Conquest, Lockstep,
// homes and archive. The password here is a throwaway test value.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const http = require("http");
const fs = require("fs");
const { HttpRoutes } = require("../server/http/routes.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASS = "t12-throwaway";
const MIME = { ".html": "text/html; charset=utf-8", ".json": "application/json" };

const live = (nick) => ({ readyState: 1, nick, __idx: 0 });
const servers = [];
after(() => { for (const s of servers) s.close(); });
async function serve({ debugOpen = false, stats = null } = {}) {
  const clock = { now: () => 105000 };
  const registry = new RoomRegistry({ endedMs: 60000, clock });
  const owned = { label: "Ann's maze" };
  const routes = new HttpRoutes({
    root: ROOT, debugOpen, pass: PASS, rooms: registry,
    records: { ownedRec: (r) => (r.code === "OWN1" ? owned : null) },
    conquests: { attackersIn: () => 2 },
    lockstep: { joinFeasible: (r) => r.code !== "FULL" },
    homes: { grid: { byCode: (c) => (c === "MAZE-7" ? { form: "hex" } : null) } },
    archive: { list: () => [{ code: "OLD" }] },
    tagOf: (cid) => "tag-" + cid, mime: MIME, fs, clock, stats });
  const srv = http.createServer((req, res) => routes.handle(req, res));
  servers.push(srv);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const get = async (p, headers) => {
    const res = await fetch("http://127.0.0.1:" + srv.address().port + p, { headers });
    return { status: res.status, headers: res.headers, text: await res.text() };
  };
  return { registry, get };
}
const room = (code, extra) => ({ code, N: 2, players: [null, null], log: [], ...extra });

test("/rooms lists live rooms with today's fields", async () => {
  const { registry, get } = await serve();
  registry.set("OWN1", room("OWN1", { sieged: true, map: "hex" }));
  registry.set("PRIV", room("PRIV", { kind: "conquest", players: [live("a"), null] }));
  registry.set("EMPTY", room("EMPTY"));
  registry.set("WAIT", room("WAIT", { name: "Lobby", host: "h", hid: "x", born: 100000,
                                      players: [live("a"), null] }));
  registry.set("HOT", room("HOT", { N: 4, started: true, hot: true, born: 105000,
                                    players: [live("a"), null, live("c"), null],
                                    free: new Set([1, 2, 3]), pending: new Set([3]) }));
  registry.set("FULL", room("FULL", { started: true, players: [live("a"), null] }));
  const r = await get("/rooms");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("content-type"), "application/json; charset=utf-8");
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(r.text, JSON.stringify([
    { code: "OWN1", kind: "owned", owner: "Ann's maze", attackers: 2, map: "hex" },
    { code: "WAIT", name: "Lobby", host: "h", hid: "x", players: 1, N: 2, state: "чака", age: 5 },
    { code: "HOT", name: "HOT", host: "", hid: "", players: 2, N: 4, state: "тече", age: 0,
      join: true, holes: [1] },
    { code: "FULL", name: "FULL", host: "", hid: "", players: 1, N: 2, state: "тече", age: 105,
      join: false },
  ]));
});

test("/room-map?code= returns only the map name", async () => {
  const { registry, get } = await serve();
  registry.set("LIVE", room("LIVE", { map: "spiral", seed: 9, owner: "cid" }));
  assert.equal((await get("/room-map?code=live@2")).text, JSON.stringify({ code: "LIVE", map: "spiral" }));
  assert.equal((await get("/room-map?code=maze-7")).text, JSON.stringify({ code: "MAZE-7", map: "hex" }));
  assert.equal((await get("/room-map?code=none")).text, JSON.stringify({ code: "NONE" }));
});

test("/debug needs the admin password unless debugOpen", async () => {
  const closed = await serve();
  closed.registry.set("D1", room("D1", { owner: "secret-cid", seed: 5 }));
  const no = await closed.get("/debug");
  assert.equal(no.status, 401);
  assert.equal(no.headers.get("www-authenticate"), 'Basic realm="pac-admin"');
  assert.equal(no.text, '{"error":"unauthorized"}');
  assert.equal((await closed.get("/drop?room=D1&to=1")).status, 401);
  const basic = (p) => ({ authorization: "Basic " + Buffer.from("admin:" + p).toString("base64") });
  assert.equal((await closed.get("/debug", basic("wrong"))).status, 401);
  const yes = await closed.get("/debug", basic(PASS));
  assert.equal(yes.status, 200);
  const out = JSON.parse(yes.text);
  assert.equal(out.стаи[0].owner, "tag-secret-cid");
  assert.ok(!yes.text.includes("\"secret-cid\""), "never the CID");
  assert.deepEqual(out.архив, [{ code: "OLD" }]);
  const open = await serve({ debugOpen: true });
  open.registry.set("D2", room("D2"));
  assert.equal((await open.get("/debug")).status, 200);
  const drop = await open.get("/drop?room=d2&to=1&n=3");
  assert.deepEqual(JSON.parse(drop.text), { ok: true, staya: "D2", dropTo: 1, dropLeft: 3 });
  assert.equal((await open.get("/drop?room=NOPE")).status, 404);
});

test("an unknown path falls through to static files", async () => {
  const { get } = await serve();
  const pkg = await get("/package.json");
  assert.equal(pkg.status, 200);
  assert.equal(pkg.headers.get("content-type"), "application/json");
  assert.equal(pkg.text, fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
  const page = await get("/");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal((await get("/no-such-file.js")).status, 404);
  assert.equal((await get("/server")).status, 404, "a directory is no file");
});

// owner 2026-12-12: the phone downloaded every file again on each visit — now kept, asked again, packed
test("static files: kept by the browser (ETag, 304) and gzipped when asked", async () => {
  const { get } = await serve();
  const a = await get("/index.html");
  assert.equal(a.status, 200); assert.equal(a.headers.get("cache-control"), "no-cache");
  const tag = a.headers.get("etag"); assert.ok(tag);
  const again = await get("/index.html", { "If-None-Match": tag });
  assert.equal(again.status, 304); assert.equal(again.text, "");
  const packed = await get("/index.html", { "Accept-Encoding": "gzip" });
  assert.equal(packed.headers.get("content-encoding"), "gzip");
  assert.equal(packed.text, a.text);   // the same page, unpacked by the browser
});

test("/stats answers the injected counts, nothing else; no stats = no route", async () => {
  const counts = { online: 1, today: 2, players: 3, mazes: 4, attacked: 0 };
  const r = await (await serve({ stats: { read: () => counts } })).get("/stats");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.deepEqual(JSON.parse(r.text), counts);
  assert.equal((await (await serve()).get("/stats")).status, 404);
});
