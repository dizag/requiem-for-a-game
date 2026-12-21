// account-desk.test.mjs — containers-login Task 8: AccountDesk, login over
// the socket (spec D3, C1, C3) with FakeAuth, real IdTickets, a real
// AccountSessions and RateLimiter, a fake ProfileBook and mover; and the
// /auth-config route of HttpRoutes. The id key is a throwaway test value.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const http = require("http");
const { AccountDesk } = require("../server/identity/account-desk.cjs");
const { IdTickets } = require("../server/identity/id-tickets.cjs");
const { AccountSessions } = require("../server/identity/account-sessions.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const { HttpRoutes } = require("../server/http/routes.cjs");
const { messageTable } = require("../server/compose/message-table.cjs");
const N = require("../src/config/relay-numbers.cjs");
const { PlayerDirectory } = require("../server/players/player-directory.cjs");
const { memoryDirectoryRecord } = require("../server/players/directory-record.cjs");

const sock = (cid, kind, tab = "t1") => {
  const s = { cid, kind, tab, readyState: 1, sent: [], closed: null };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = (code) => { s.closed = code; };
  return s;
};
const last = (s) => s.sent[s.sent.length - 1];

function make({ auth = new FakeAuth({ tokV: { uid: "u1", verified: true },
                                      tokU: { uid: "u2", verified: false } }), now = 1000,
               opts = {} } = {}) {
  const clock = { now: () => now };
  const tickets = new IdTickets({ key: "t8-throwaway", clock, accountTtlMs: N.ACCOUNT_TICKET_MS,
                                  idBytes: N.GUEST_ID_BYTES });
  const sessions = new AccountSessions({ send: (ws, m) => ws.send(JSON.stringify(m)),
                                         closeCode: N.CLOSE_ELSEWHERE });
  const ensured = [], moves = [];
  const profiles = { ensure: (id) => ensured.push(id), seen() {} };
  const sockets = [];
  // the fake mover rewrites the sockets' cid, as PlayerMove does
  const mover = { move: async (from, to) => {
    moves.push([from, to]);
    for (const s of sockets) if (s.cid === from) s.cid = to;
  } };
  const desk = new AccountDesk({ auth, tickets, sessions, profiles, mover, clock,
                                 tokenMax: N.TOKEN_MAX, perMin: N.AUTH_PER_MIN, ...opts });
  return { desk, tickets, sessions, ensured, moves, sockets, clock, setNow: (t) => { now = t; } };
}

test("relay numbers: TOKEN_MAX 4096, AUTH_PER_MIN 10", () => {
  assert.equal(N.TOKEN_MAX, 4096);
  assert.equal(N.AUTH_PER_MIN, 10);
});

test("no auth configured -> off", async () => {
  const { desk } = make({ auth: null });
  const ws = sock("g-a", "guest");
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.deepEqual(last(ws), { t: "auth", k: "off" });
  assert.equal(ws.cid, "g-a");
});

test("unverified email -> unverified, cid unchanged, no move", async () => {
  const { desk, moves, ensured } = make();
  const ws = sock("g-a", "guest");
  await desk.onAuth(ws, { token: "tokU", tab: "t1" });
  assert.deepEqual(last(ws), { t: "auth", k: "unverified" });
  assert.equal(ws.cid, "g-a");
  assert.equal(ws.kind, "guest");
  assert.deepEqual(moves, []);
  assert.deepEqual(ensured, []);
});

test("unknown token -> bad, the socket stays as it was", async () => {
  const { desk, moves } = make();
  const ws = sock("g-a", "guest");
  await desk.onAuth(ws, { token: "nope", tab: "t1" });
  assert.deepEqual(last(ws), { t: "auth", k: "bad" });
  assert.equal(ws.cid, "g-a");
  assert.deepEqual(moves, []);
});

test("verified guest -> ok, move called g-a->u1, profile ensured, ticket checks as account", async () => {
  const { desk, moves, ensured, tickets, sessions, sockets } = make();
  const ws = sock("g-a", "guest");
  const mate = sock("g-a", "guest");   // the same tab's lobby socket
  sockets.push(ws, mate);
  sessions.claim("g-a", "t1", ws);
  sessions.claim("g-a", "t1", mate);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  const r = last(ws);
  assert.equal(r.t, "auth");
  assert.equal(r.k, "ok");
  assert.equal(r.id, "u1");
  assert.equal(tickets.check("u1", r.key), "account");
  assert.deepEqual(moves, [["g-a", "u1"]]);
  assert.deepEqual(ensured, ["u1"]);
  assert.equal(ws.cid, "u1");
  assert.equal(ws.kind, "account");
  assert.equal(mate.cid, "u1");
  assert.equal(mate.kind, "account");
  // the guest's session entry does not linger; both sockets are under u1
  assert.equal(sessions.tabOf("g-a"), null);
  assert.equal(sessions.tabOf("u1"), "t1");
  sessions.release(ws);
  sessions.release(mate);
  assert.equal(sessions.tabOf("u1"), null, "both sockets were held under u1");
  assert.equal(ws.closed, null, "no socket of the tab was evicted");
  assert.equal(mate.closed, null);
});

test("login evicts the same account's other tab (C1)", async () => {
  const { desk, sessions } = make();
  const old = sock("u1", "account", "t0");
  sessions.claim("u1", "t0", old);
  const ws = sock("g-a", "guest");
  sessions.claim("g-a", "t1", ws);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.equal(last(ws).k, "ok");
  assert.equal(old.closed, N.CLOSE_ELSEWHERE);
  assert.deepEqual(last(old), { t: "ident", k: "elsewhere" });
});

test("re-auth same uid renews key, no second move", async () => {
  const { desk, moves, tickets, setNow, sessions } = make();
  const ws = sock("g-a", "guest");
  sessions.claim("g-a", "t1", ws);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  const first = last(ws).key;
  setNow(5000);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  const r = last(ws);
  assert.equal(r.k, "ok");
  assert.notEqual(r.key, first);
  assert.equal(Number(r.key.split(".")[0]), 5000 + N.ACCOUNT_TICKET_MS, "a fresh 12 h ticket");
  assert.equal(tickets.check("u1", r.key), "account");
  assert.deepEqual(moves, [["g-a", "u1"]]);
  assert.equal(ws.closed, null);
  assert.equal(sessions.tabOf("u1"), "t1");
});

test("token over TOKEN_MAX -> bad, verify not called", async () => {
  const calls = [];
  const auth = { verify: async (t) => { calls.push(t); return { uid: "u1", verified: true }; } };
  const { desk } = make({ auth });
  for (const token of ["x".repeat(N.TOKEN_MAX + 1), null, "", 7]) {
    const ws = sock("g-a", "guest");
    await desk.onAuth(ws, { token, tab: "t1" });
    assert.deepEqual(last(ws), { t: "auth", k: "bad" });
  }
  assert.deepEqual(calls, []);
  const ws = sock("g-a", "guest");
  await desk.onAuth(ws, { token: "x".repeat(N.TOKEN_MAX), tab: "t1" });
  assert.equal(last(ws).k, "ok");
});

test("a missing or over-long tab -> bad, verify not called", async () => {
  const calls = [];
  const auth = { verify: async (t) => { calls.push(t); return { uid: "u1", verified: true }; } };
  const { desk } = make({ auth });
  for (const tab of [undefined, "", "t".repeat(N.TAB_MAX + 1)]) {
    const ws = sock("g-a", "guest");
    await desk.onAuth(ws, { token: "tokV", tab });
    assert.deepEqual(last(ws), { t: "auth", k: "bad" });
  }
  assert.deepEqual(calls, []);
});

test("11th auth in a minute -> busy", async () => {
  const { desk, setNow } = make();
  const ws = sock("g-a", "guest");
  for (let i = 0; i < N.AUTH_PER_MIN; i++) {
    await desk.onAuth(ws, { token: "nope", tab: "t1" });
    assert.equal(last(ws).k, "bad");
  }
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.deepEqual(last(ws), { t: "auth", k: "busy" });
  assert.equal(ws.cid, "g-a");
  const other = sock("g-b", "guest");
  await desk.onAuth(other, { token: "nope", tab: "t2" });
  assert.equal(last(other).k, "bad", "the limit is per socket");
  setNow(1000 + 60000);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.equal(last(ws).k, "ok", "a new minute");
});

test("a second auth while one is in flight -> busy", async () => {
  let release;
  const auth = { verify: () => new Promise((r) => { release = () => r({ uid: "u1", verified: true }); }) };
  const { desk, moves } = make({ auth });
  const ws = sock("g-a", "guest");
  const first = desk.onAuth(ws, { token: "a", tab: "t1" });
  await desk.onAuth(ws, { token: "b", tab: "t1" });
  assert.deepEqual(last(ws), { t: "auth", k: "busy" });
  release();
  await first;
  assert.equal(last(ws).k, "ok");
  assert.deepEqual(moves, [["g-a", "u1"]]);
});

test("a socket closed while its token was checked is not moved", async () => {
  let release;
  const auth = { verify: () => new Promise((r) => { release = () => r({ uid: "u1", verified: true }); }) };
  const { desk, moves, sessions } = make({ auth });
  const ws = sock("g-a", "guest");
  const p = desk.onAuth(ws, { token: "a", tab: "t1" });
  ws.readyState = 3;
  release();
  await p;
  assert.deepEqual(moves, []);
  assert.equal(ws.cid, "g-a");
  assert.equal(sessions.tabOf("u1"), null);
});

test("a socket closed during the move is not claimed; a later tab never evicts it", async () => {
  const { desk, sessions, sockets, moves } = make();
  const evicted = [];
  sessions.onEvicted = (s) => evicted.push(s);
  const ws = sock("g-a", "guest");
  const mate = sock("g-a", "guest");
  sockets.push(ws, mate);
  sessions.claim("g-a", "t1", ws);
  sessions.claim("g-a", "t1", mate);
  // the lobby socket closes while the commit is pending (its close released nothing)
  const move = desk.mover.move;
  desk.mover.move = async (from, to) => { await move(from, to); mate.readyState = 3; sessions.release(mate); };
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.deepEqual(moves, [["g-a", "u1"]]);
  assert.equal(last(ws).k, "ok", "the open socket is logged in");
  assert.deepEqual(sessions.socketsOf("u1"), [ws], "the closed socket is not held under u1");
  const next = sock("u1", "account", "t2");
  sessions.claim("u1", "t2", next);
  assert.deepEqual(evicted, [ws], "only the open socket goes the seat close path");
  assert.equal(mate.closed, null);

  // the asking socket itself closes during the move: nothing claimed, no reply
  const r = make();
  const ws2 = sock("g-b", "guest");
  r.sockets.push(ws2);
  r.sessions.claim("g-b", "t1", ws2);
  const move2 = r.desk.mover.move;
  r.desk.mover.move = async (from, to) => { await move2(from, to); ws2.readyState = 3; };
  const sent = ws2.sent.length;
  await r.desk.onAuth(ws2, { token: "tokV", tab: "t1" });
  assert.equal(ws2.sent.length, sent, "no reply to a closed socket");
  assert.equal(r.sessions.tabOf("u1"), null);
  assert.deepEqual(r.moves, [["g-b", "u1"]], "the holdings still moved");
});

test("logout: the socket is unidentified, its session released, reply out", async () => {
  const { desk, sessions } = make();
  const ws = sock("g-a", "guest");
  sessions.claim("g-a", "t1", ws);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  desk.onLogout(ws);
  assert.deepEqual(last(ws), { t: "auth", k: "out" });
  assert.equal(ws.cid, undefined);
  assert.equal(ws.kind, undefined);
  assert.equal(sessions.tabOf("u1"), null);
  // the reply never carries more than its kind (no name, no e-mail)
  assert.deepEqual(Object.keys(last(ws)), ["t", "k"]);
});

test("message table: auth and logout go to the desk", async () => {
  const seen = [];
  const accountDesk = { onAuth: (ws, m) => seen.push(["auth", m.token]), onLogout: () => seen.push(["out"]) };
  const { table } = messageTable({ accountDesk });
  table.auth({}, { t: "auth", token: "x" });
  table.logout({}, { t: "logout" });
  assert.deepEqual(seen, [["auth", "x"], ["out"]]);
});

// players-admin Task 5: the nick on the server, seeded from the Google first name
const googleAuth = () => new FakeAuth({ tokG: { uid: "u1", verified: true, email: "x@example.test",
                                                emailVerified: true, name: "Bo Smith" } });
function withDirectory() {
  const directory = new PlayerDirectory({ record: memoryDirectoryRecord(), queue: { add() {} },
                                          clock: { now: () => 0 } });
  const taken = [], outs = [];
  const opts = { nickOf: (id) => directory.nickOf(id), nickSeed: (id, f) => directory.seedNick(id, f),
                 onTaken: (ws) => taken.push(ws), onOut: (ws) => outs.push(ws.cid) };
  const m = make({ auth: googleAuth(), opts });
  // the real PlayerMove emits "playerMoved" before its commit
  const move = m.desk.mover.move;
  m.desk.mover.move = async (from, to) => { directory.onMoved({ from, to }); return move(from, to); };
  return { ...m, directory, taken, outs };
}

test("first Google login with no nick: the reply's nick is the first name", async () => {
  const { desk, sessions, directory } = withDirectory();
  const ws = sock("g-a", "guest");
  sessions.claim("g-a", "t1", ws);
  await desk.onAuth(ws, { token: "tokG", tab: "t1" });
  assert.equal(last(ws).k, "ok");
  assert.equal(last(ws).nick, "Bo");
  assert.equal(directory.nickOf("u1"), "Bo");
  assert.ok(!JSON.stringify(ws.sent).includes("example.test"), "no e-mail goes out");
  assert.ok(!JSON.stringify(ws.sent).includes("Smith"), "no full name goes out");
});

test("a guest with nick Zed logs in: Zed is carried, not overwritten", async () => {
  const { desk, sessions, directory } = withDirectory();
  directory.setNick("g-a", "Zed", "guest");
  const ws = sock("g-a", "guest");
  sessions.claim("g-a", "t1", ws);
  await desk.onAuth(ws, { token: "tokG", tab: "t1" });
  assert.equal(last(ws).nick, "Zed");
  assert.equal(directory.nickOf("u1"), "Zed");
});

test("an account's own nick wins over the guest's and the first name", async () => {
  const { desk, sessions, directory } = withDirectory();
  directory.setNick("u1", "Mine", "account");
  directory.setNick("g-a", "Zed", "guest");
  const ws = sock("g-a", "guest");
  sessions.claim("g-a", "t1", ws);
  await desk.onAuth(ws, { token: "tokG", tab: "t1" });
  assert.equal(last(ws).nick, "Mine");
});

test("onTaken is called for each mate; onOut on logout, before the cid is cleared", async () => {
  const { desk, sessions, sockets, taken, outs } = withDirectory();
  const ws = sock("g-a", "guest");
  const mate = sock("g-a", "guest");
  sockets.push(ws, mate);
  sessions.claim("g-a", "t1", ws);
  sessions.claim("g-a", "t1", mate);
  await desk.onAuth(ws, { token: "tokG", tab: "t1" });
  assert.equal(taken.length, 2);
  assert.ok(taken.includes(ws) && taken.includes(mate));
  desk.onLogout(ws);
  assert.deepEqual(outs, ["u1"]);
});

test("without the nick options the reply's nick is empty", async () => {
  const { desk, sessions } = make();
  const ws = sock("g-a", "guest");
  sessions.claim("g-a", "t1", ws);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.equal(last(ws).nick, "");
});

const servers = [];
after(() => { for (const s of servers) s.close(); });
async function routesWith(authWeb) {
  const clock = { now: () => 0 };
  const routes = new HttpRoutes({ root: "/nonexistent", debugOpen: false, pass: "x", rooms: null,
                                  records: null, conquests: null, lockstep: null, homes: null,
                                  archive: null, tagOf: String, mime: {}, fs: { existsSync: () => false },
                                  clock, authWeb });
  const srv = http.createServer((req, res) => routes.handle(req, res));
  servers.push(srv);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const res = await fetch("http://127.0.0.1:" + srv.address().port + "/auth-config");
  return { status: res.status, type: res.headers.get("content-type"), text: await res.text() };
}

test("/auth-config 404 without web config, JSON with it", async () => {
  assert.equal((await routesWith(undefined)).status, 404);
  assert.equal((await routesWith("")).status, 404);
  const web = '{"apiKey":"public-web-key","authDomain":"demo.firebaseapp.com","projectId":"demo"}';
  const r = await routesWith(web);
  assert.equal(r.status, 200);
  assert.equal(r.type, "application/json; charset=utf-8");
  assert.deepEqual(JSON.parse(r.text), JSON.parse(web));
});

// final fix wave C2: a banned account (BanGate.refuses: its uid, or the
// socket's address) never gets back in through a login: the guest is not
// moved, nothing is claimed, the socket hears "banned" and is closed
test("a banned uid logging in from a clean guest socket is refused and closed", async () => {
  const asked = [];
  const banned = (ws, uid) => { asked.push(uid); return uid === "u1"; };
  const { desk, moves, ensured, sessions } = make({ opts: { banned } });
  const ws = sock("g-clean", "guest");
  sessions.claim("g-clean", "t1", ws);
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.deepEqual(asked, ["u1"]);
  assert.deepEqual(ws.sent, [{ t: "auth", k: "bad" }, { t: "ident", k: "banned" }]);
  assert.notEqual(ws.closed, null, "the socket is closed");
  assert.equal(ws.cid, "g-clean");
  assert.equal(ws.kind, "guest");
  assert.deepEqual(moves, []);
  assert.deepEqual(ensured, []);
  assert.equal(sessions.tabOf("u1"), null);
});

test("a uid that is not banned logs in as before", async () => {
  const { desk } = make({ opts: { banned: () => false } });
  const ws = sock("g-a", "guest");
  await desk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.equal(last(ws).k, "ok");
});
