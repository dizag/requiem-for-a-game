// clan-page-live.test.mjs — clans part 1, the page's live mode
// (design-clans.md, „Кланът в релето“): the ticket this page uses (the
// game's own, from its id book), the relay link (side ident, then
// clanHello) and the model's wallet points. A fake socket; no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pickTicket } from "../src/clans/link/ticket.js";
import { createRelayLink } from "../src/clans/link/relay-link.js";
import { newPlayer, receive, screen } from "../src/clans/page/model.js";
import CFG from "../src/config/clans.json" with { type: "json" };

const book = ({ mine = null, entries = [], keys = {}, last = null } = {}) => {
  let me = mine;
  return {
    mine: () => me,
    last: () => last,
    entries: () => entries,
    use: (id) => { if (!keys[id]) return false; me = { id, key: keys[id].key, kind: keys[id].kind }; return true; },
    tab: () => "tab-1",
  };
};

test("pickTicket: this tab's own player first", () => {
  const t = pickTicket(book({ mine: { id: "g-me", key: "k1", kind: "guest" } }));
  assert.deepEqual(t, { id: "g-me", key: "k1", tab: "tab-1" });
});

test("pickTicket: a new tab takes the player the game last played as", () => {
  const keys = { "g-a": { key: "kg", kind: "guest" }, "g-b": { key: "kb", kind: "guest" }, "u-1": { key: "ku", kind: "account" } };
  const entries = [{ id: "g-a", kind: "guest" }, { id: "u-1", kind: "account" }, { id: "g-b", kind: "guest" }];
  assert.equal(pickTicket(book({ entries, keys, last: "g-b" })).id, "g-b");
  assert.equal(pickTicket(book({ entries, keys, last: "g-gone" })).id, "u-1");
});

test("pickTicket: else an account from the book, else a guest; none -> null", () => {
  const keys = { "g-a": { key: "kg", kind: "guest" }, "u-1": { key: "ku", kind: "account" } };
  const entries = [{ id: "g-a", kind: "guest" }, { id: "u-1", kind: "account" }];
  assert.equal(pickTicket(book({ entries, keys })).id, "u-1");
  assert.equal(pickTicket(book({ entries: [entries[0]], keys })).id, "g-a");
  assert.equal(pickTicket(book()), null);
});

function fakeSocket(){
  const made = [];
  class WS {
    constructor(url){ this.url = url; this.sent = []; this.readyState = 0; made.push(this); }
    send(s){ this.sent.push(JSON.parse(s)); }
    close(){ this.readyState = 3; this.onclose && this.onclose(); }
    open(){ this.readyState = 1; this.onopen(); }
    hear(m){ this.onmessage({ data: JSON.stringify(m) }); }
  }
  return { WS, made };
}

const ticket = { id: "g-me", key: "k1", tab: "tab-1" };

test("relay link: side ident on open; clanHello only once the relay says ok", () => {
  const { WS, made } = fakeSocket();
  const states = [];
  const link = createRelayLink({ WebSocket: WS, url: "ws://h/room", ticket, onMsg: () => {}, onState: (s) => states.push(s) });
  link.hello("ANA");
  const ws = made[0];
  assert.equal(ws.url, "ws://h/room");
  ws.open();
  assert.deepEqual(ws.sent, [{ t: "ident", id: "g-me", key: "k1", tab: "tab-1", side: true }]);
  ws.hear({ t: "ident", k: "ok", id: "g-me" });
  assert.deepEqual(ws.sent.at(-1), { t: "clanHello", nick: "ANA" });
  assert.deepEqual(states, ["connecting", "ready"]);
});

test("relay link: a refused ticket is noTicket; a closed socket is closed; sends wait for ready", () => {
  const { WS, made } = fakeSocket();
  const states = [];
  const link = createRelayLink({ WebSocket: WS, url: "u", ticket, onMsg: () => {}, onState: (s) => states.push(s) });
  made[0].open();
  link.send({ t: "clanFind" });
  assert.equal(made[0].sent.length, 1);
  made[0].hear({ t: "ident", k: "bad" });
  assert.equal(states.at(-1), "noTicket");
  const link2 = createRelayLink({ WebSocket: WS, url: "u", ticket, onMsg: () => {}, onState: (s) => states.push(s) });
  made[1].close();
  assert.equal(states.at(-1), "closed");
  assert.ok(link2);
});

test("relay link: clan messages go to onMsg, the nick can be set after ready", () => {
  const { WS, made } = fakeSocket();
  const got = [];
  const link = createRelayLink({ WebSocket: WS, url: "u", ticket, onMsg: (m) => got.push(m.t), onState: () => {} });
  made[0].open();
  made[0].hear({ t: "ident", k: "ok", id: "g-me" });
  assert.equal(made[0].sent.length, 1);
  link.hello("BOB");
  link.send({ t: "clanFind" });
  assert.deepEqual(made[0].sent.slice(1), [{ t: "clanHello", nick: "BOB" }, { t: "clanFind" }]);
  made[0].hear({ t: "clanYou", id: "p1" });
  made[0].hear({ t: "clanList", clans: [], delivered: 2, points: 90 });
  assert.deepEqual(got, ["clanYou", "clanList"]);
});

test("model: clanList keeps the wallet points; screen shows them and an empty roster has no one to invite", () => {
  const p = newPlayer();
  receive(p, { t: "clanList", clans: [], delivered: 1, points: 75 }, CFG);
  assert.equal(p.points, 75);
  const s = screen(p, "p1", CFG, p.points, []);
  assert.equal(s.wallet, 75);
  receive(p, { t: "clanMe", clan: { id: "c1", name: "O", tag: "O", frame: CFG.clan.frames[0], notice: "",
    vault: { points: 0 }, members: [{ id: "p1", role: "leader" }], asks: [], invites: [], applies: [],
    terms: { fee: 0, vouch: false, deliveries: 0 } }, invites: [], nicks: { p1: "ANA" } }, CFG);
  assert.deepEqual(screen(p, "p1", CFG, 75, []).clan.others, []);
});

test("model: a clan's trial not done greys the ask with how many trial packages are missing", () => {
  const p = newPlayer();
  const terms = { fee: 0, vouch: false, deliveries: 0, trial: 3 };
  receive(p, { t: "clanList", clans: [{ id: "c1", tag: "O", name: "O", terms, trial: 1 }], delivered: 9, points: 0 }, CFG);
  assert.deepEqual(screen(p, "p1", CFG, 0, []).list[0].short, { key: "clans.shortTrial", n: 2 });
  receive(p, { t: "clanList", clans: [{ id: "c1", tag: "O", name: "O", terms, trial: 3 }], delivered: 9, points: 0 }, CFG);
  assert.equal(screen(p, "p1", CFG, 0, []).list[0].short, null);
});
