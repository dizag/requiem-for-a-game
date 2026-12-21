// lobby-nick.test.mjs — players-admin Task 5 (client): the nick the relay
// keeps. IdClient emits "nick" from an ok ident reply; AccountCommands tells
// the page the nick of an ok auth reply; the lobby's saveNick sends
// {t:"nick", value} on the lobby line; the view never overwrites a focused
// nick field; the presence line holds a nick until the socket identified.
import { test } from "node:test";
import assert from "node:assert/strict";
import { IdBook } from "../src/app/identity/id-book.js";
import { IdClient } from "../src/app/identity/id-client.js";
import { AccountModel } from "../src/app/account/model.js";
import { AccountCommands } from "../src/app/account/commands.js";
import { createCommands } from "../src/app/lobby/commands.js";
import { createView } from "../src/app/lobby/view.js";
import { ID_OUT } from "../src/adapters/net-relay/relay-protocol.js";
import { openPresence } from "../src/adapters/net-relay/relay-presence.js";

class MemStore {
  constructor(){ this.m = new Map(); }
  getItem(k){ return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v){ this.m.set(k, String(v)); }
  removeItem(k){ this.m.delete(k); }
}
let tabN = 0;
const newBook = () => new IdBook({ local: new MemStore(), session: new MemStore(),
                                   makeTab: () => "tab-" + (++tabN) });

test("IdClient: an ok ident reply with a nick string emits 'nick'; none, nothing", () => {
  const client = new IdClient({ book: newBook(), fetch: async () => ({ ok: false, status: 500 }) });
  const got = [];
  client.on("nick", (n) => got.push(n));
  assert.equal(client.onIdent({ t: "ident", k: "ok", id: "g-1", nick: "Zed" }), false);
  client.onIdent({ t: "ident", k: "ok", id: "g-1", nick: "" });
  client.onIdent({ t: "ident", k: "ok", id: "g-1" });
  client.onIdent({ t: "ident", k: "ok", id: "g-1", nick: 42 });
  assert.deepEqual(got, ["Zed", ""]);
});

test("AccountCommands: an ok auth reply's nick goes to the page", () => {
  const book = newBook();
  book.adopt({ id: "g-1", key: "gk-1", kind: "guest" });
  const auth = { onToken(){}, signOut: async () => {} };
  const net = { send(){}, open(){}, reident(){} };
  const nicks = [];
  const page = { useId(){}, nick: (n) => nicks.push(n) };
  const cmds = new AccountCommands({ model: new AccountModel({ canLogin: true }), auth, net, book, page });
  cmds.onReply({ t: "auth", k: "ok", id: "u1", key: "k", nick: "Bo" });
  cmds.onReply({ t: "auth", k: "ok", id: "u1", key: "k" });
  assert.deepEqual(nicks, ["Bo"]);
});

test("ID_OUT.nick builds {t:'nick', value}; a non-string is null", () => {
  assert.deepEqual(ID_OUT.nick("Zed"), { t: "nick", value: "Zed" });
  assert.equal(ID_OUT.nick(42), null);
});

test("lobby saveNick: the shell keeps it and the lobby line sends the shell's nick", () => {
  let nick = "";
  const shell = { setNick: (v) => { nick = String(v || "").slice(0, 20); }, myNick: () => nick.trim() };
  const sent = [];
  const cmd = createCommands({ store: { get: () => ({}) }, shell, line: () => ({ nick: (v) => sent.push(v) }) });
  cmd.saveNick({ value: " Zed " });
  assert.equal(nick, " Zed ");
  assert.deepEqual(sent, ["Zed"]);
  // no line given (tests, an old page): the shell still keeps it
  createCommands({ store: { get: () => ({}) }, shell }).saveNick({ value: "Kim" });
  assert.equal(nick, "Kim");
});

// a minimal DOM: the root holds one #lobbyNick field
function fakeDom(){
  const doc = { activeElement: null };
  const field = { id: "lobbyNick", value: "" };
  const listeners = {};
  const root = {
    ownerDocument: doc,
    querySelector: (sel) => (sel === "#lobbyNick" ? field : null),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
  };
  return { doc, field, root, fire: (type) => listeners[type]({ target: field }) };
}

test("view: showNick fills the field only when it is not focused", () => {
  const { doc, field, root } = fakeDom();
  const view = createView(root, {});
  view.showNick("Bo");
  assert.equal(field.value, "Bo");
  doc.activeElement = field;
  field.value = "typing";
  view.showNick("Server");
  assert.equal(field.value, "typing", "a focused field keeps what the player types");
});

test("view: a change of the nick field saves it", () => {
  const { field, root, fire } = fakeDom();
  const saved = [];
  createView(root, { saveNick: (a) => saved.push(a.value), nick(){} });
  field.value = "Zed";
  fire("change");
  assert.deepEqual(saved, ["Zed"]);
});

// a fake socket for the presence line
function fakeWS(){
  const made = [];
  class WS {
    constructor(url){ this.url = url; this.readyState = 0; this.sent = []; made.push(this); }
    send(s){ this.sent.push(JSON.parse(s)); }
    close(){ this.readyState = 3; }
    open(){ this.readyState = 1; this.onopen(); }
    hear(m){ this.onmessage({ data: JSON.stringify(m) }); }
  }
  return { WS, made };
}

test("presence: a nick waits for the socket's ident, then goes after it", () => {
  const { WS, made } = fakeWS();
  const p = openPresence({ url: "ws://x/room", id: "g-1", WebSocket: WS, onMsg(){}, retryMs: 0, home: false,
                           ident: () => ({ id: "g-1", key: "k", tab: "t" }), onIdent: () => false });
  assert.equal(p.nick("Zed"), true);
  const s = made[0];
  assert.deepEqual(s.sent, [], "held while the socket is not open");
  s.open();
  assert.deepEqual(s.sent.map((m) => m.t), ["ident", "nick"], "ident first, then the nick");
  assert.deepEqual(s.sent[1], { t: "nick", value: "Zed" });
  assert.equal(p.nick(42), false);
  p.close();
});

test("presence: an account's nick waits for the ident answer", () => {
  const { WS, made } = fakeWS();
  const p = openPresence({ url: "ws://x/room", id: "u1", WebSocket: WS, onMsg(){}, retryMs: 0, home: false,
                           ident: () => ({ id: "u1", key: "k", tab: "t" }), onIdent: () => false,
                           waitReply: () => true });
  p.nick("Bo");
  const s = made[0];
  s.open();
  assert.ok(!s.sent.some((m) => m.t === "nick"), "not before the ident answer");
  s.hear({ t: "ident", k: "ok", id: "u1", nick: "" });
  assert.deepEqual(s.sent.filter((m) => m.t === "nick"), [{ t: "nick", value: "Bo" }]);
  p.close();
});

// ---- players-admin T5 pre-review: an empty server nick never wipes the local one ----
import { syncNick } from "../src/app/identity/nick-sync.js";

test("syncNick: a non-empty server nick replaces the local one, nothing is sent", () => {
  const took = [], sent = [];
  syncNick("Bo", { local: () => "Zed", take: (n) => took.push(n), send: (n) => sent.push(n) });
  assert.deepEqual(took, ["Bo"]);
  assert.deepEqual(sent, []);
});

test("syncNick: an empty server nick is ignored; a local nick is sent once to the server", () => {
  const took = [], sent = [];
  syncNick("", { local: () => "Zed", take: (n) => took.push(n), send: (n) => sent.push(n) });
  assert.deepEqual(took, []);
  assert.deepEqual(sent, ["Zed"]);
});

test("syncNick: an empty server nick and no local nick — nothing taken, nothing sent", () => {
  const took = [], sent = [];
  syncNick("", { local: () => "", take: (n) => took.push(n), send: (n) => sent.push(n) });
  syncNick(undefined, { local: () => "", take: (n) => took.push(n), send: (n) => sent.push(n) });
  assert.deepEqual(took, []);
  assert.deepEqual(sent, []);
});
