// id-book.test.mjs — containers-login Task 10 (D1): the page's identity.
// IdBook keeps one JSON record in localStorage "pac.ids" ({[id]: {key,
// kind, copy}}) and this tab's {id, tab} in sessionStorage "pac.me";
// IdClient asks POST /ident for a new guest and answers the relay's
// {t:"ident", k} replies; relay-net sends {t:"ident"} first on open when
// it is given an ident(). Fake storages and fake sockets; no relay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IdBook } from "../src/app/identity/id-book.js";
import { IdClient } from "../src/app/identity/id-client.js";
import { createRelayNet, openPresence } from "../src/adapters/net-relay/relay-net.js";

class MemStore {
  constructor(){ this.m = new Map(); }
  getItem(k){ return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v){ this.m.set(k, String(v)); }
  removeItem(k){ this.m.delete(k); }
}
class ThrowStore {
  getItem(){ throw new Error("blocked"); }
  setItem(){ throw new Error("blocked"); }
  removeItem(){ throw new Error("blocked"); }
}
class QuotaStore extends MemStore {
  setItem(){ const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; }
}

// a /ident that hands out g-1, g-2, ... (calls counts the POSTs)
function identServer(status = 200){
  const s = { calls: 0 };
  s.fetch = async (url, init) => {
    s.calls++; s.last = { url, init };
    if (status !== 200) return { ok: false, status, json: async () => ({}) };
    const n = s.calls;
    return { ok: true, status: 200, json: async () => ({ id: "g-" + n, key: "key-" + n }) };
  };
  return s;
}
let tabN = 0;
const makeTab = () => "tab-" + (++tabN);
function page(local, session, server){
  const book = new IdBook({ local, session, makeTab });
  return { book, client: new IdClient({ book, fetch: server.fetch, url: "/ident" }) };
}

test("new tab with empty storage asks /ident and stores one entry", async () => {
  const local = new MemStore(), session = new MemStore(), srv = identServer();
  const { client } = page(local, session, srv);
  const me = await client.ensure();
  assert.equal(srv.calls, 1);
  assert.equal(srv.last.url, "/ident");
  assert.equal(srv.last.init.method, "POST");
  assert.deepEqual({ id: me.id, key: me.key }, { id: "g-1", key: "key-1" });
  assert.equal(typeof me.tab, "string");
  const ids = JSON.parse(local.getItem("pac.ids"));
  assert.deepEqual(Object.keys(ids), ["g-1"]);
  assert.deepEqual({ key: ids["g-1"].key, kind: ids["g-1"].kind }, { key: "key-1", kind: "guest" });
  assert.deepEqual(JSON.parse(session.getItem("pac.me")), { id: "g-1", tab: me.tab, guest: "g-1" });
});

test("reload keeps the tab's entry via sessionStorage", async () => {
  const local = new MemStore(), session = new MemStore(), srv = identServer();
  const first = await page(local, session, srv).client.ensure();
  const again = await page(local, session, srv).client.ensure();   // the reload
  assert.equal(srv.calls, 1);
  assert.deepEqual(again, first);
});

test("two tabs get two different guest ids in one pac.ids", async () => {
  const local = new MemStore(), srv = identServer();
  const a = page(local, new MemStore(), srv), b = page(local, new MemStore(), srv);
  const ma = await a.client.ensure(), mb = await b.client.ensure();
  assert.notEqual(ma.id, mb.id);
  assert.notEqual(ma.tab, mb.tab);
  assert.deepEqual(Object.keys(JSON.parse(local.getItem("pac.ids"))).sort(), [ma.id, mb.id].sort());
  assert.deepEqual(b.book.entries().map((e) => e.id).sort(), [ma.id, mb.id].sort());
  assert.ok(b.book.entries().every((e) => e.kind === "guest" && !("key" in e)));
});

test("corrupt pac.ids JSON -> treated empty, fresh guest", async () => {
  const local = new MemStore(), session = new MemStore(), srv = identServer();
  local.setItem("pac.ids", "{oops");
  session.setItem("pac.me", JSON.stringify({ id: "g-old", tab: "t" }));
  const me = await page(local, session, srv).client.ensure();
  assert.match(me.id, /^g-/);
  assert.equal(srv.calls, 1);
  assert.deepEqual(Object.keys(JSON.parse(local.getItem("pac.ids"))), [me.id]);
});

test("storage that throws on every call -> fresh guest, no throw", async () => {
  const srv = identServer();
  const { book, client } = page(new ThrowStore(), new ThrowStore(), srv);
  const me = await client.ensure();
  assert.equal(me.id, "g-1");
  assert.equal(typeof book.tab(), "string");
  assert.deepEqual(book.mine(), { id: "g-1", key: "key-1", kind: "guest" });
  assert.doesNotThrow(() => { book.setCopy("g-1", { pts: 1 }); book.drop("g-1"); book.entries(); });
  // a page whose storage objects themselves are missing
  const bare = page(null, undefined, identServer());
  assert.equal((await bare.client.ensure()).id, "g-1");
});

test("quota error on write -> play continues with the in-memory id", async () => {
  const srv = identServer();
  const { book, client } = page(new QuotaStore(), new QuotaStore(), srv);
  const me = await client.ensure();
  assert.equal(me.id, "g-1");
  assert.deepEqual(await client.ensure(), me);     // the same id, no new /ident
  assert.equal(srv.calls, 1);
  assert.deepEqual(client.relayHooks().ident(), { id: "g-1", key: "key-1", tab: me.tab });
  assert.deepEqual(book.entries(), [{ id: "g-1", kind: "guest" }]);
});

test("an old relay (/ident 404) -> an in-memory CID and no ident hook", async () => {
  const local = new MemStore(), session = new MemStore(), srv = identServer(404);
  const { client } = page(local, session, srv);
  const me = await client.ensure();
  assert.match(me.id, /^[0-9a-f-]{36}$/);
  assert.equal(me.key, null);
  assert.equal(client.legacy, true);
  assert.deepEqual(client.relayHooks(), {});
  assert.equal(local.getItem("pac.ids"), null);
});

test("setCopy keeps a display copy on the entry, never in the ident", async () => {
  const local = new MemStore(), srv = identServer();
  const { book, client } = page(local, new MemStore(), srv);
  const me = await client.ensure();
  book.setCopy(me.id, { squares: 3 });
  assert.deepEqual(JSON.parse(local.getItem("pac.ids"))[me.id].copy, { squares: 3 });
  assert.deepEqual(Object.keys(client.relayHooks().ident()).sort(), ["id", "key", "tab"]);
});

test("ident replies: new adopts, expired falls back to the guest, elsewhere evicts, bad re-makes the tab once", async () => {
  const local = new MemStore(), srv = identServer();
  const { book, client } = page(local, new MemStore(), srv);
  const me = await client.ensure();
  const seen = [];
  client.on("id", (id) => seen.push(["id", id]));
  client.on("evicted", () => seen.push(["evicted"]));
  // ok: nothing to do
  assert.equal(client.onIdent({ t: "ident", k: "ok", id: me.id }), false);
  // new: the relay gave another guest
  assert.equal(client.onIdent({ t: "ident", k: "new", id: "g-9", key: "key-9" }), false);
  assert.deepEqual(book.mine(), { id: "g-9", key: "key-9", kind: "guest" });
  // expired: an account entry is dropped, the tab falls back to a guest
  book.adopt({ id: "acct", key: "ak", kind: "account" });
  assert.equal(client.onIdent({ t: "ident", k: "expired" }), true);    // say ident again
  assert.ok(!book.entries().some((e) => e.id === "acct"));
  assert.equal(book.mine().kind, "guest");
  // elsewhere: only the event, no re-ident
  assert.equal(client.onIdent({ t: "ident", k: "elsewhere" }), false);
  // bad: a new tab token once, then no loop
  const tab0 = book.tab();
  assert.equal(client.onIdent({ t: "ident", k: "bad" }), true);
  assert.notEqual(book.tab(), tab0);
  assert.equal(client.onIdent({ t: "ident", k: "bad" }), false);
  // unknown kinds are ignored
  assert.equal(client.onIdent({ t: "ident", k: "what" }), false);
  assert.deepEqual(seen, [["id", "g-9"], ["id", book.mine().id], ["evicted"]]);
});

// a fake WebSocket: records what is sent; the test opens it
class FakeWS {
  static all = [];
  constructor(url){ this.url = url; this.readyState = 0; this.sent = []; FakeWS.all.push(this); }
  send(s){ this.sent.push(JSON.parse(s)); }
  close(){ this.readyState = 3; }
  open(){ this.readyState = 1; this.onopen && this.onopen(); }
  recv(m){ this.onmessage && this.onmessage({ data: JSON.stringify(m) }); }
}
const IDENT = () => ({ id: "g-1", key: "key-1", tab: "tab-x" });

test("relay-net sends ident before anything else when given", async () => {
  FakeWS.all = [];
  const net = createRelayNet({ url: "ws://x/room", id: "g-1", WebSocket: FakeWS, ident: IDENT });
  net.open("ROOM@2", { mode: "conquest" }).catch(() => {});
  FakeWS.all[0].open();
  assert.deepEqual(FakeWS.all[0].sent[0], { t: "ident", id: "g-1", key: "key-1", tab: "tab-x" });
  assert.ok(FakeWS.all[0].sent.length > 1);
  assert.equal(FakeWS.all[0].sent.filter((m) => m.t === "ident").length, 1);
  // the home socket (a net with no room open) and the lobby's presence socket too
  createRelayNet({ url: "ws://x/room", id: "g-1", WebSocket: FakeWS, ident: IDENT }).home().catch(() => {});
  FakeWS.all[1].open();
  assert.equal(FakeWS.all[1].sent[0].t, "ident");
  assert.equal(FakeWS.all[1].sent[1].t, "home");
  FakeWS.all[1].recv({ t: "home", seed: 1 });      // answered: its timer ends
  const p = openPresence({ url: "ws://x/room", id: "g-1", WebSocket: FakeWS, onMsg(){}, ident: IDENT, retryMs: 0 });
  FakeWS.all[2].open();
  assert.deepEqual(FakeWS.all[2].sent.map((m) => m.t), ["ident", "home"]);
  p.close();
});

test("relay-net without ident behaves as today (no ident sent)", async () => {
  FakeWS.all = [];
  const net = createRelayNet({ url: "ws://x/room", id: "cid-1", WebSocket: FakeWS });
  net.open("ROOM@2", {}).catch(() => {});
  FakeWS.all[0].open();
  assert.equal(FakeWS.all[0].sent[0].t, "join");
  assert.equal(FakeWS.all[0].sent[0].id, "cid-1");
  const p = openPresence({ url: "ws://x/room", id: "cid-1", WebSocket: FakeWS, onMsg(){}, retryMs: 0 });
  FakeWS.all[1].open();
  assert.deepEqual(FakeWS.all[1].sent, [{ t: "home", id: "cid-1" }]);
  p.close();
});

test("relay-net hands ident replies to onIdent; true sends ident again; elsewhere stops the reconnect", async () => {
  FakeWS.all = [];
  const got = [];
  const onIdent = (m) => { got.push(m.k); return m.k === "bad"; };
  const net = createRelayNet({ url: "ws://x/room", id: "g-1", WebSocket: FakeWS, ident: IDENT, onIdent });
  net.open("ROOM@2", {}).catch(() => {});
  const ws = FakeWS.all[0];
  ws.open();
  const n0 = ws.sent.length;
  ws.recv({ t: "ident", k: "bad" });
  assert.equal(ws.sent.length, n0 + 1);
  assert.equal(ws.sent[n0].t, "ident");
  ws.recv({ t: "ident", k: "elsewhere" });
  assert.deepEqual(got, ["bad", "elsewhere"]);
  assert.equal(net.status().dead, true);
  // the lobby socket: elsewhere ends its retries
  FakeWS.all = [];
  const p = openPresence({ url: "ws://x/room", id: "g-1", WebSocket: FakeWS, onMsg(){}, ident: IDENT,
                          onIdent, retryMs: 5 });
  FakeWS.all[0].open();
  FakeWS.all[0].recv({ t: "ident", k: "elsewhere" });
  FakeWS.all[0].close(); FakeWS.all[0].onclose();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(FakeWS.all.length, 1);
  p.close();
});

test("RelayDialer passes the ident hooks on only when the page has them", async () => {
  const { RelayDialer } = await import("../src/app/session/relay-dialer.js");
  const made = [];
  const parts = (relay) => ({ relay, createRelayNet: (o) => { made.push(o); return {}; },
                              onSignal(){}, onTransit(){}, onMap(){} });
  const onIdent = () => false;
  const waitReply = () => false;
  new RelayDialer(parts({ url: "ws://x/room", ident: IDENT, onIdent, waitReply })).dial({ id: "g-1" });
  new RelayDialer(parts({ url: "ws://x/room" })).dial({ id: "cid" });
  assert.equal(made[0].ident, IDENT);
  assert.equal(made[0].onIdent, onIdent);
  assert.equal(made[0].waitReply, waitReply);
  assert.ok(!("ident" in made[1]) && !("onIdent" in made[1]) && !("waitReply" in made[1]));
});

test("expired falls back to this tab's own guest, never another tab's (fix round 1)", async () => {
  const local = new MemStore(), srv = identServer();
  const a = page(local, new MemStore(), srv), b = page(local, new MemStore(), srv);
  const ma = await a.client.ensure();          // tab A: guest g-1
  const mb = await b.client.ensure();          // tab B: guest g-2 (shared pac.ids)
  // tab A logs in as an account, its ticket then expires: back to g-1
  a.book.adopt({ id: "acct", key: "ak", kind: "account" });
  assert.equal(a.client.onIdent({ t: "ident", k: "expired" }), true);
  assert.equal(a.book.mine().id, ma.id);
  // a tab with no guest of its own (C: only an account) never takes B's
  const c = page(local, new MemStore(), srv);
  c.book.adopt({ id: "acct2", key: "ak2", kind: "account" });
  const ids = [];
  c.client.on("id", (id) => ids.push(id));
  assert.equal(c.client.onIdent({ t: "ident", k: "expired" }), true);
  assert.equal(c.book.mine(), null);
  assert.deepEqual(ids, []);
  const say = c.client.relayHooks().ident();
  assert.notEqual(say.id, mb.id);
  assert.equal(say.key, null);                  // the relay gives it a new guest
  assert.ok(b.book.entries().some((e) => e.id === mb.id));
});

test("an account's socket holds join / home until the ident answer; a guest's does not (fix round 1)", async () => {
  const local = new MemStore(), srv = identServer();
  const { book, client } = page(local, new MemStore(), srv);
  await client.ensure();
  assert.equal(client.relayHooks().waitReply(), false);     // a guest: no wait
  book.adopt({ id: "acct", key: "ak", kind: "account" });
  const hooks = client.relayHooks();
  assert.equal(hooks.waitReply(), true);
  FakeWS.all = [];
  const net = createRelayNet({ url: "ws://x/room", id: "acct", WebSocket: FakeWS, ...hooks });
  net.open("ROOM@2", { mode: "conquest" }).catch(() => {});
  const ws = FakeWS.all[0];
  ws.open();
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident"]);     // nothing else yet
  assert.equal(ws.sent[0].id, "acct");
  ws.recv({ t: "ident", k: "expired" });                   // -> ident again as the guest
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident", "ident"]);
  assert.equal(ws.sent[1].id, "g-1");
  ws.recv({ t: "ident", k: "ok", id: "g-1" });             // settled: the join goes
  const ts = ws.sent.map((m) => m.t);
  assert.deepEqual(ts.slice(0, 3), ["ident", "ident", "home"]);
  assert.ok(ts.includes("join"));
  // presence: elsewhere drops the held home
  FakeWS.all = [];
  book.adopt({ id: "acct", key: "ak", kind: "account" });
  const p = openPresence({ url: "ws://x/room", id: "acct", WebSocket: FakeWS, onMsg(){}, retryMs: 0,
                          ...client.relayHooks() });
  FakeWS.all[0].open();
  FakeWS.all[0].recv({ t: "ident", k: "elsewhere" });
  assert.deepEqual(FakeWS.all[0].sent.map((m) => m.t), ["ident"]);
  p.close();
});

test("clans part 1: last() is the id this browser last played as (adopt / use), shared by the tabs", () => {
  const local = new MemStore();
  const a = new IdBook({ local, session: new MemStore(), makeTab });
  assert.equal(a.last(), null);
  a.adopt({ id: "g-1", key: "k1", kind: "guest" });
  a.adopt({ id: "g-2", key: "k2", kind: "guest" });
  assert.equal(a.last(), "g-2");
  a.use("g-1");
  const b = new IdBook({ local, session: new MemStore(), makeTab });
  assert.equal(b.last(), "g-1");
  b.drop("g-1");
  assert.equal(b.last(), null);
});

test("clans part 1: ensure() on a tab that already plays as someone marks them last", async () => {
  const local = new MemStore(), session = new MemStore(), srv = identServer();
  const one = page(local, session, srv);
  await one.client.ensure();                       // g-1, this tab
  page(local, new MemStore(), srv).book.adopt({ id: "g-9", key: "k9", kind: "guest" });   // another tab
  assert.equal(one.book.last(), "g-9");
  await page(local, session, srv).client.ensure();  // this tab reloads
  assert.equal(one.book.last(), "g-1");
  assert.equal(srv.calls, 1);
});

test("players-admin T8: k:banned emits \"banned\" and asks for no new ident", () => {
  const book = new IdBook({ local: new MemStore(), session: new MemStore(), makeTab });
  const ids = new IdClient({ book, fetch: identServer().fetch });
  const got = [];
  ids.on("banned", () => got.push("banned"));
  assert.equal(ids.onIdent({ t: "ident", k: "banned" }), false);
  assert.deepEqual(got, ["banned"]);
});

test("players-admin T8 fix 1: banned is told once per page, whichever line says it", () => {
  const book = new IdBook({ local: new MemStore(), session: new MemStore(), makeTab });
  const ids = new IdClient({ book, fetch: identServer().fetch });
  let n = 0;
  ids.on("banned", () => { n++; });
  assert.equal(ids.banned, false);
  ids.onIdent({ t: "ident", k: "banned" });
  ids.onIdent({ t: "ident", k: "banned" });
  assert.equal(n, 1); assert.equal(ids.banned, true);
});

test("players-admin T8 fix 1: POST /ident 403 marks banned (no legacy), the tab plays on an in-memory id", async () => {
  const book = new IdBook({ local: new MemStore(), session: new MemStore(), makeTab });
  const ids = new IdClient({ book, fetch: identServer(403).fetch, makeId: () => "mem-1" });
  let n = 0;
  ids.on("banned", () => { n++; });
  const me = await ids.ensure();
  assert.equal(me.id, "mem-1");
  assert.equal(ids.banned, true); assert.equal(ids.legacy, false); assert.equal(n, 1);
  ids.onIdent({ t: "ident", k: "banned" });           // the socket says it too: no second notice
  assert.equal(n, 1);
  // a listener added after the 403 reads the getter (main.js does)
  const late = new IdClient({ book: new IdBook({ local: new MemStore(), session: new MemStore(), makeTab }),
                              fetch: identServer(403).fetch });
  await late.ensure();
  assert.equal(late.banned, true);
});

test("players-admin T8 fix 1: banned ends the room's net (net.banned), the lobby line's retries and its held messages", async () => {
  FakeWS.all = [];
  const toasts = [];
  const book = new IdBook({ local: new MemStore(), session: new MemStore(), makeTab });
  const ids = new IdClient({ book, fetch: identServer().fetch });
  ids.on("banned", () => toasts.push("net.banned"));
  const onIdent = (m) => ids.onIdent(m);
  const net = createRelayNet({ url: "ws://x/room", id: "g-1", WebSocket: FakeWS, ident: IDENT, onIdent });
  net.open("ROOM@2", {}).catch(() => {});
  FakeWS.all[0].open();
  FakeWS.all[0].recv({ t: "ident", k: "banned" });
  assert.equal(net.status().dead, true);
  assert.match(net.status().msg, /stopped by the game's owner/);
  // the lobby line: no retry after banned; an account's held home is dropped
  FakeWS.all = [];
  const p = openPresence({ url: "ws://x/room", id: "g-1", WebSocket: FakeWS, onMsg(){}, ident: IDENT,
                          onIdent, waitReply: () => true, retryMs: 5 });
  p.shop();
  FakeWS.all[0].open();
  FakeWS.all[0].recv({ t: "ident", k: "banned" });
  assert.deepEqual(FakeWS.all[0].sent.map((m) => m.t), ["ident"], "nothing held goes out");
  FakeWS.all[0].close(); FakeWS.all[0].onclose();
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(FakeWS.all.length, 1, "no reconnect");
  assert.deepEqual(toasts, ["net.banned"], "one notice for both lines");
  p.close();
});

test("players-admin T8 fix 1: IDENT_END is the one list of line-ending replies", async () => {
  const { IDENT_END, endsLine } = await import("../src/adapters/net-relay/relay-protocol.js");
  assert.deepEqual(Object.keys(IDENT_END), ["elsewhere", "banned"]);
  assert.ok(Object.isFrozen(IDENT_END));
  for (const k of ["elsewhere", "banned"]) assert.equal(endsLine({ t: "ident", k }), true);
  for (const m of [{ k: "ok" }, { k: "toString" }, {}, null]) assert.equal(endsLine(m), false);
});
