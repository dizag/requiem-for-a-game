// identity.test.mjs — containers-login Task 2: server-issued ids. IdTickets
// (HMAC tickets: a guest's never expires, an account's lasts
// ACCOUNT_TICKET_MS), secretOf (NAME, then NAME_FILE), IdentityGate (the
// {t:"ident"} message and today's raw m.id), the router's optional
// identity, POST /ident and its per-address limit. Fakes only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { IdTickets } = require("../server/identity/id-tickets.cjs");
const { IdentityGate } = require("../server/identity/identity-gate.cjs");
const { secretOf } = require("../server/config/secrets.cjs");
const { RateLimiter } = require("../server/http/rate-limiter.cjs");
const { MessageRouter } = require("../server/protocol/message-router.cjs");
const { HttpRoutes } = require("../server/http/routes.cjs");
const { buildAccountSide } = require("../server/compose/account-side.cjs");
const N = require("../src/config/relay-numbers.cjs");

const clock = { now: 1000 };
const fakeClock = { now: () => clock.now };
const t = new IdTickets({ key: "test-key", clock: fakeClock, accountTtlMs: N.ACCOUNT_TICKET_MS,
                          idBytes: N.GUEST_ID_BYTES });

function sock() {
  const sent = [];
  return { sent, ws: { room: null, idx: -1, send: (s) => sent.push(JSON.parse(s)) } };
}
function gateOf({ rawIds = true, sessions } = {}) {
  return new IdentityGate({ tickets: t, rawIds, idMax: 40, sessions });
}

test("relay numbers carry the identity values", () => {
  assert.equal(N.GUEST_ID_BYTES, 16); assert.equal(N.ACCOUNT_TICKET_MS, 43200000);
  assert.equal(N.TAB_MAX, 64); assert.equal(N.KEY_MAX, 200); assert.equal(N.IDENT_PER_MIN, 30);
});

test("guest ticket checks; tampered id or key fails", () => {
  const g = t.issueGuest(); assert.match(g.id, /^g-[A-Za-z0-9_-]{22}$/);
  assert.match(g.key, /^0\.[A-Za-z0-9_-]+$/);
  assert.equal(t.check(g.id, g.key), "guest");
  assert.equal(t.check("g-other", g.key), null); assert.equal(t.check(g.id, g.key + "x"), null);
  assert.notEqual(t.issueGuest().id, g.id);
  // another key never checks
  const other = new IdTickets({ key: "other", clock: fakeClock, accountTtlMs: 1, idBytes: 16 });
  assert.equal(other.check(g.id, g.key), null);
});

test("account ticket expires after ACCOUNT_TICKET_MS", () => {
  const a = t.forAccount("u1");
  assert.equal(a.id, "u1"); assert.equal(a.exp, clock.now + 43200000);
  assert.equal(t.check("u1", a.key), "account"); assert.equal(t.check("u2", a.key), null);
  const at = clock.now;
  clock.now = at + 43200000; assert.equal(t.check("u1", a.key), "account");
  clock.now = at + 43200001; assert.equal(t.check("u1", a.key), null);
  assert.equal(t.expired("u1", a.key), true);
  clock.now = at;
});

test("malformed keys and ids check as null", () => {
  for (const k of [undefined, null, 5, "", "0", ".x", "x.y", "-1.abc", "0.!!", {}])
    assert.equal(t.check("g-a", k), null);
  assert.equal(t.check(undefined, t.issueGuest().key), null);
  assert.equal(t.expired("g-a", "0.x"), false);
});

test("secretOf reads NAME, then NAME_FILE, else null", () => {
  const files = { "/run/secrets/id": "  s3cret\n" };
  const fs = { readFileSync: (p) => { if (!(p in files)) throw new Error("ENOENT"); return files[p]; } };
  assert.equal(secretOf({ K: "direct", K_FILE: "/run/secrets/id" }, "K", fs), "direct");
  assert.equal(secretOf({ K_FILE: "/run/secrets/id" }, "K", fs), "s3cret");
  assert.equal(secretOf({}, "K", fs), null);
  assert.equal(secretOf({ K: "" }, "K", fs), null);
});

test("router without identity keeps raw m.id (today)", () => {
  const router = new MessageRouter({ admin: { onAdmin() {}, handles: () => false, handle() {} },
                                     idMax: 40, before: {}, guard: () => false, table: {} });
  const ws = { room: null, idx: -1 };
  router.onMessage(ws, Buffer.from(JSON.stringify({ t: "home", id: "g-abc" })));
  assert.equal(ws.cid, "g-abc");
});

test("router with identity: ident first, then rawId as step 4", () => {
  const calls = [];
  const identity = { onIdent: (ws, m) => calls.push(["ident", m.id]),
                     rawId: (ws, m) => calls.push(["raw", m.id]) };
  const router = new MessageRouter({ admin: { onAdmin() {}, handles: () => false, handle() {} },
                                     idMax: 40, identity,
                                     before: { home: () => calls.push(["home"]) },
                                     guard: () => false, table: {} });
  const ws = { room: null, idx: -1 };
  router.onMessage(ws, Buffer.from(JSON.stringify({ t: "ident", id: "u1", key: "k", tab: "t" })));
  router.onMessage(ws, Buffer.from(JSON.stringify({ t: "home", id: "u1" })));
  assert.deepEqual(calls, [["ident", "u1"], ["raw", "u1"], ["home"]]);
  assert.equal(ws.cid, undefined);
});

test("raw id is today's CID when rawIds (cut to idMax, once, never admin)", () => {
  const gate = gateOf();
  const { ws } = sock();
  gate.rawId(ws, { id: "x".repeat(50) }); assert.equal(ws.cid, "x".repeat(40));
  gate.rawId(ws, { id: "other" }); assert.equal(ws.cid, "x".repeat(40));
  const a = sock().ws; a.admin = true; gate.rawId(a, { id: "u1" }); assert.equal(a.cid, undefined);
  const e = sock().ws; gate.rawId(e, { id: "" }); gate.rawId(e, { id: 5 }); assert.equal(e.cid, undefined);
});

test("raw id equal to a g- id is ignored even with rawIds", () => {
  const gate = gateOf(); const { ws } = sock();
  gate.rawId(ws, { id: "g-abc" }); assert.equal(ws.cid, undefined);
});

test("raw id ignored when rawIds is false (auth on)", () => {
  const gate = gateOf({ rawIds: false }); const { ws } = sock();
  gate.rawId(ws, { id: "u1" }); assert.equal(ws.cid, undefined);
});

test("ident with a valid key sets cid, kind, tab, claims and answers ok", () => {
  const claims = [];
  const gate = gateOf({ sessions: { claim: (id, tab, w) => claims.push([id, tab, w]) } });
  const g = t.issueGuest(); const { ws, sent } = sock();
  gate.onIdent(ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.deepEqual(sent, [{ t: "ident", k: "ok", id: g.id, nick: "" }]);
  assert.equal(ws.cid, g.id); assert.equal(ws.kind, "guest"); assert.equal(ws.tab, "t1");
  assert.deepEqual(claims, [[g.id, "t1", ws]]);
  const a = t.forAccount("u1"); const s2 = sock();
  gate.onIdent(s2.ws, { t: "ident", id: "u1", key: a.key, tab: "t2" });
  assert.equal(s2.ws.cid, "u1"); assert.equal(s2.ws.kind, "account");
  assert.deepEqual(s2.sent, [{ t: "ident", k: "ok", id: "u1", nick: "" }]);
});

test("ident without sessions works (claim is a no-op)", () => {
  const g = t.issueGuest(); const { ws, sent } = sock();
  gateOf().onIdent(ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.equal(sent[0].k, "ok"); assert.equal(ws.cid, g.id);
});

test("ident with a bad key yields a new guest, never the asked id", () => {
  const gate = gateOf(); const { ws, sent } = sock();
  gate.onIdent(ws, { t: "ident", id: "u1", key: "0.bad", tab: "t1" });
  assert.equal(sent[0].k, "new"); assert.notEqual(ws.cid, "u1"); assert.match(ws.cid, /^g-/);
  assert.equal(sent[0].id, ws.cid); assert.equal(t.check(sent[0].id, sent[0].key), "guest");
  assert.equal(ws.kind, "guest"); assert.equal(ws.tab, "t1");
  // a guest key for another guest id is bad too; no key at all is a new guest
  const other = t.issueGuest(); const s2 = sock();
  gate.onIdent(s2.ws, { t: "ident", id: "g-mine", key: other.key, tab: "t1" });
  assert.equal(s2.sent[0].k, "new"); assert.notEqual(s2.ws.cid, "g-mine");
  const s3 = sock(); gate.onIdent(s3.ws, { t: "ident", tab: "t1" });
  assert.equal(s3.sent[0].k, "new"); assert.match(s3.ws.cid, /^g-/);
});

test("ident with an expired account key answers expired and sets no cid", () => {
  const gate = gateOf(); const a = t.forAccount("u1"); const at = clock.now;
  clock.now = at + N.ACCOUNT_TICKET_MS + 1;
  const { ws, sent } = sock();
  gate.onIdent(ws, { t: "ident", id: "u1", key: a.key, tab: "t1" });
  clock.now = at;
  assert.deepEqual(sent, [{ t: "ident", k: "expired" }]); assert.equal(ws.cid, undefined);
});

test("tab and key longer than TAB_MAX / KEY_MAX are refused as bad", () => {
  const gate = gateOf(); const g = t.issueGuest();
  for (const tab of [undefined, 5, "", "t".repeat(N.TAB_MAX + 1)]) {
    const { ws, sent } = sock();
    gate.onIdent(ws, { t: "ident", id: g.id, key: g.key, tab });
    assert.deepEqual(sent, [{ t: "ident", k: "bad" }]); assert.equal(ws.cid, undefined);
  }
  const ok = sock(); gate.onIdent(ok.ws, { t: "ident", id: g.id, key: g.key, tab: "t".repeat(N.TAB_MAX) });
  assert.equal(ok.sent[0].k, "ok");
  // an over-long key is a bad key: a new guest, not the asked id
  const { ws, sent } = sock();
  gate.onIdent(ws, { t: "ident", id: g.id, key: g.key + "x".repeat(N.KEY_MAX), tab: "t1" });
  assert.equal(sent[0].k, "new"); assert.notEqual(ws.cid, g.id); assert.match(ws.cid, /^g-/);
});

test("ident on an identified socket keeps its cid; never on an admin socket", () => {
  const gate = gateOf(); const g = t.issueGuest();
  const { ws, sent } = sock(); ws.cid = "c1";
  gate.onIdent(ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.deepEqual(sent, [{ t: "ident", k: "ok", id: "c1", nick: "" }]); assert.equal(ws.cid, "c1");
  const a = sock(); a.ws.admin = true;
  gate.onIdent(a.ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.deepEqual(a.sent, []); assert.equal(a.ws.cid, undefined);
});

test("players-admin T5: the ok reply carries the player's own nick, also when already identified", () => {
  const nicks = { u1: "Bo" };
  const gate = new IdentityGate({ tickets: t, rawIds: false, idMax: 40, nickOf: (id) => nicks[id] || "" });
  const a = t.forAccount("u1"); const { ws, sent } = sock();
  gate.onIdent(ws, { t: "ident", id: "u1", key: a.key, tab: "t1" });
  assert.deepEqual(sent, [{ t: "ident", k: "ok", id: "u1", nick: "Bo" }]);
  gate.onIdent(ws, { t: "ident", id: "u1", key: a.key, tab: "t1" });
  assert.deepEqual(sent[1], { t: "ident", k: "ok", id: "u1", nick: "Bo" });
});

// players-admin Task 8: banned(ws, id) is asked before the verdict table
function bannedGate(isBanned) {
  const asked = [];
  const gate = new IdentityGate({ tickets: t, rawIds: true, idMax: 40,
                                  banned: (ws, id) => { asked.push(id); return isBanned(ws, id); } });
  return { gate, asked };
}
const closable = () => { const s = sock(); s.ws.closed = 0; s.ws.close = () => { s.ws.closed++; }; return s; };

test("players-admin T8: a banned guest pid's ident gets k:banned, no cid, and the socket closes", () => {
  const g = t.issueGuest();
  const { gate, asked } = bannedGate((ws, id) => id === g.id);
  const { ws, sent } = closable();
  gate.onIdent(ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.deepEqual(sent, [{ t: "ident", k: "banned" }]);
  assert.equal(ws.cid, undefined); assert.equal(ws.closed, 1);
  assert.deepEqual(asked, [g.id]);
});

test("players-admin T8: a banned account pid's ident gets k:banned (onAccount never runs)", () => {
  const seen = [];
  const gate = new IdentityGate({ tickets: t, rawIds: false, idMax: 40, banned: (ws, id) => id === "u9",
                                  onAccount: (id) => seen.push(id) });
  const a = t.forAccount("u9"); const { ws, sent } = closable();
  gate.onIdent(ws, { t: "ident", id: "u9", key: a.key, tab: "t1" });
  assert.deepEqual(sent, [{ t: "ident", k: "banned" }]);
  assert.equal(ws.cid, undefined); assert.deepEqual(seen, []);
});

test("players-admin T8: a banned address gets k:banned even with no key (no new guest)", () => {
  const { gate } = bannedGate((ws) => ws.addr === "1.2.3.4");
  const { ws, sent } = closable(); ws.addr = "1.2.3.4";
  gate.onIdent(ws, { t: "ident", tab: "t1" });
  assert.deepEqual(sent, [{ t: "ident", k: "banned" }]); assert.equal(ws.cid, undefined);
});

test("players-admin T8: an identified socket is asked by its own cid; a side ident is refused too", () => {
  const g = t.issueGuest();
  const { gate, asked } = bannedGate((ws, id) => id === "c1" || id === g.id);
  const a = closable(); a.ws.cid = "c1";
  gate.onIdent(a.ws, { t: "ident", id: "other", key: "k", tab: "t1" });
  assert.deepEqual(a.sent, [{ t: "ident", k: "banned" }]);
  assert.equal(asked[0], "c1");
  const s = closable();
  gate.onIdent(s.ws, { t: "ident", id: g.id, key: g.key, tab: "t1", side: true });
  assert.deepEqual(s.sent, [{ t: "ident", k: "banned" }]); assert.equal(s.ws.side, undefined);
});

test("players-admin T8: not banned (and the default banned) changes nothing; admin is never asked", () => {
  const g = t.issueGuest();
  const { gate, asked } = bannedGate(() => false);
  const { ws, sent } = closable();
  gate.onIdent(ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.equal(sent[0].k, "ok"); assert.equal(ws.closed, 0);
  const ad = closable(); ad.ws.admin = true;
  gate.onIdent(ad.ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.equal(asked.length, 1);
  const d = sock();
  gateOf().onIdent(d.ws, { t: "ident", id: g.id, key: g.key, tab: "t1" });
  assert.equal(d.sent[0].k, "ok");
});

test("RateLimiter: perMin per key per minute, then a new minute", () => {
  const c = { now: 0 }; const lim = new RateLimiter({ clock: { now: () => c.now }, perMin: 2 });
  assert.equal(lim.allow("a"), true); assert.equal(lim.allow("a"), true);
  assert.equal(lim.allow("a"), false); assert.equal(lim.allow("b"), true);
  c.now = 60000; assert.equal(lim.allow("a"), true);
});

function fakeRes() {
  const r = { code: 0, body: "", headers: null };
  r.writeHead = (code, h) => { r.code = code; r.headers = h; };
  r.end = (b) => { r.body = b || ""; };
  return r;
}
function routesOf(idents) {
  return new HttpRoutes({ root: "/nowhere", fs: { existsSync: () => false }, mime: {}, clock: fakeClock,
                          idents });
}

test("POST /ident gives a new guest, limited per remote address", () => {
  const side = buildAccountSide({ idKey: "k", rawIds: true, clock: fakeClock, idMax: 40 });
  const routes = routesOf(side.idents);
  const post = (addr) => {
    const res = fakeRes();
    routes.handle({ method: "POST", url: "/ident", headers: {}, socket: { remoteAddress: addr } }, res);
    return res;
  };
  const r = post("1.2.3.4"); assert.equal(r.code, 200);
  const g = JSON.parse(r.body); assert.match(g.id, /^g-/);
  assert.equal(side.tickets.check(g.id, g.key), "guest");
  for (let i = 1; i < N.IDENT_PER_MIN; i++) assert.equal(post("1.2.3.4").code, 200);
  assert.equal(post("1.2.3.4").code, 429);
  assert.equal(post("5.6.7.8").code, 200);
  const get = fakeRes();
  routes.handle({ method: "GET", url: "/ident", headers: {}, socket: { remoteAddress: "9.9.9.9" } }, get);
  assert.equal(get.code, 405);
});

test("players-admin T8: POST /ident from a banned address is 403 {error:banned}, no guest made", () => {
  const side = buildAccountSide({ idKey: "k", rawIds: true, clock: fakeClock, idMax: 40 });
  const asked = [];
  const routes = new HttpRoutes({ root: "/nowhere", fs: { existsSync: () => false }, mime: {}, clock: fakeClock,
                                  idents: side.idents, banned: (addr) => { asked.push(addr); return addr === "1.2.3.4"; } });
  const post = (addr) => {
    const res = fakeRes();
    routes.handle({ method: "POST", url: "/ident", headers: {}, socket: { remoteAddress: addr } }, res);
    return res;
  };
  const r = post("1.2.3.4");
  assert.equal(r.code, 403); assert.deepEqual(JSON.parse(r.body), { error: "banned" });
  assert.equal(post("5.6.7.8").code, 200);
  assert.deepEqual(asked, ["1.2.3.4", "5.6.7.8"]);
  // the default (no banned) lets everyone through
  const open = fakeRes();
  routesOf(side.idents).handle({ method: "POST", url: "/ident", headers: {}, socket: { remoteAddress: "1.2.3.4" } }, open);
  assert.equal(open.code, 200);
});

test("without idents, /ident is a plain static path (404)", () => {
  const res = fakeRes();
  routesOf(undefined).handle({ method: "POST", url: "/ident", headers: {}, socket: {} }, res);
  assert.equal(res.code, 404);
});

test("account side: each build has its own limiter; the gate follows rawIds", () => {
  const a = buildAccountSide({ idKey: "k", rawIds: false, clock: fakeClock, idMax: 40 });
  const ws = { room: null, idx: -1 }; a.identity.rawId(ws, { id: "u1" });
  assert.equal(ws.cid, undefined);
  const b = buildAccountSide({ idKey: "k", rawIds: true, clock: fakeClock, idMax: 40 });
  assert.notEqual(a.idents.limiter, b.idents.limiter);
  // the same key: a guest of one build checks in the other
  const g = a.tickets.issueGuest(); assert.equal(b.tickets.check(g.id, g.key), "guest");
});

test("players-admin T9: a banned raw m.id is never named (rawIds, dev only): k:banned and closed", () => {
  const { gate, asked } = bannedGate((ws, id) => id === "u9");
  const { ws, sent } = closable();
  gate.rawId(ws, { id: "u9" });
  assert.equal(ws.cid, undefined); assert.deepEqual(sent, [{ t: "ident", k: "banned" }]);
  assert.equal(ws.closed, 1); assert.deepEqual(asked, ["u9"]);
  const ok = closable();
  gate.rawId(ok.ws, { id: "u1" });
  assert.equal(ok.ws.cid, "u1"); assert.equal(ok.ws.closed, 0);
});

test("players-admin T9: a new guest made at ident runs onGuest (the bus's guestIssued), not onIdentified", () => {
  const { RelayEvents } = require("../server/events.cjs");
  const events = new RelayEvents();
  const heard = [];
  events.on("guestIssued", (ws) => heard.push(["guest", ws.cid]));
  events.on("identified", (ws) => heard.push(["identified", ws.cid]));
  const side = buildAccountSide({ idKey: "k", rawIds: false, clock: fakeClock, idMax: 40, events });
  const { ws, sent } = sock();
  side.identity.onIdent(ws, { t: "ident", tab: "t1" });
  assert.equal(sent[0].k, "new");
  assert.deepEqual(heard, [["guest", ws.cid]]);
});

test("players-admin T9: buildAccountSide passes banned to the gate", () => {
  const side = buildAccountSide({ idKey: "k", rawIds: false, clock: fakeClock, idMax: 40,
                                  banned: (ws) => ws.addr === "6.6.6.6" });
  const { ws, sent } = closable(); ws.addr = "6.6.6.6";
  side.identity.onIdent(ws, { t: "ident", tab: "t1" });
  assert.deepEqual(sent, [{ t: "ident", k: "banned" }]);
});

// final fix wave T9: rawId says whether it refused the id, so the router stops
test("rawId -> true only for a banned raw id (the socket is closed); else false", () => {
  const gate = new IdentityGate({ tickets: t, rawIds: true, idMax: 40, banned: (ws, id) => id === "bad" });
  const { ws, sent } = sock(); let closed = false; ws.close = () => { closed = true; };
  assert.equal(gate.rawId(ws, { id: "bad" }), true);
  assert.deepEqual(sent, [{ t: "ident", k: "banned" }]);
  assert.equal(closed, true);
  assert.equal(ws.cid, undefined);
  const ok = sock().ws;
  assert.equal(gate.rawId(ok, { id: "fine" }), false);
  assert.equal(ok.cid, "fine");
  assert.equal(gate.rawId(sock().ws, { id: "g-x" }), false);
});
