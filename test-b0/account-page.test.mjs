// account-page.test.mjs — containers-login Task 11 (goal 1, D3, C1, C3): the
// page's account panel in the lobby. AccountModel (guest | signingIn |
// unverified | account | evicted), AccountCommands (the auth port's token
// -> {t:"auth", token, tab}; the relay's {t:"auth", k} replies from a
// table; logout -> "out" -> this tab's own guest; an evicted tab waits for
// "Play here"), AccountLine (the account socket: ident first, then the
// queued messages; it never reconnects by itself). Fake auth port, fake
// net, fake sockets and a fake clock; no DOM, no Firebase.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { AccountModel, viewOf, FIREBASE_ERR, errKey } from "../src/app/account/model.js";
import { AccountCommands } from "../src/app/account/commands.js";
import { AccountLine } from "../src/app/account/line.js";
import { IdBook } from "../src/app/identity/id-book.js";
import { IdClient } from "../src/app/identity/id-client.js";
import { createNoneAuth } from "../src/adapters/auth-none/none-auth.js";
import { createFirebaseAuth, FIREBASE_SDK } from "../src/adapters/auth-firebase/firebase-auth.js";
import en from "../src/lang/en.js";

class MemStore {
  constructor(){ this.m = new Map(); }
  getItem(k){ return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v){ this.m.set(k, String(v)); }
  removeItem(k){ this.m.delete(k); }
}
let tabN = 0;
const newBook = () => new IdBook({ local: new MemStore(), session: new MemStore(),
                                   makeTab: () => "tab-" + (++tabN) });

// a fake clock: timers run only when the test says so
function fakeClock(){
  let now = 0, id = 0;
  const timers = new Map();
  return {
    setTimeout(fn, ms){ timers.set(++id, { fn, at: now + ms }); return id; },
    clearTimeout(i){ timers.delete(i); },
    run(ms){
      now += ms;
      for (const [i, tm] of [...timers]) if (tm.at <= now){ timers.delete(i); tm.fn(); }
    },
  };
}
// the account socket as the commands see it
function fakeNet(){
  return { opens: 0, sent: [], reidents: 0, closes: 0,
           open(){ this.opens++; }, send(m){ this.sent.push(m); }, reident(){ this.reidents++; },
           close(){ this.closes++; } };
}
// the auth port (src/ports/auth.js) with scripted results
function fakeAuth(){
  const a = { available: true, calls: [], fail: null, cb: null };
  const call = (name) => async (...args) => {
    a.calls.push([name, ...args]);
    if (a.fail){ const e = new Error(a.fail); e.code = a.fail; throw e; }
  };
  for (const n of ["signInGoogle", "signInEmail", "signUpEmail", "resetPassword", "resendConfirm", "signOut"])
    a[n] = call(n);
  a.onToken = (cb) => { a.cb = cb; };
  a.user = () => null;
  return a;
}
function setup({ book = newBook(), clock = fakeClock() } = {}){
  book.adopt({ id: "g-1", key: "gk-1", kind: "guest" });
  const model = new AccountModel({ canLogin: true });
  const auth = fakeAuth(), net = fakeNet();
  const page = { ids: [], lobbies: 0, here: 0,
                 useId(id){ this.ids.push(id); }, toLobby(){ this.lobbies++; }, playHere(){ this.here++; } };
  const cmds = new AccountCommands({ model, auth, net, book, page });
  return { model, auth, net, book, page, cmds, clock };
}
const flush = () => new Promise((r) => setImmediate(r));

test("a token from the auth port goes out as {t:'auth', token, tab}", () => {
  const { auth, net, book, model } = setup();
  auth.cb("tok-1");
  assert.deepEqual(net.sent, [{ t: "auth", token: "tok-1", tab: book.tab() }]);
  assert.equal(model.get().state, "signingIn");
});

test("ok reply -> account state, book adopts uid entry", () => {
  const { auth, cmds, model, book, page } = setup();
  auth.cb("tok-1");
  cmds.onReply({ t: "auth", k: "ok", id: "uid-7", key: "acct-key" });
  assert.equal(model.get().state, "account");
  assert.deepEqual(book.mine(), { id: "uid-7", key: "acct-key", kind: "account" });
  assert.equal(book.ownGuest(), "g-1", "this tab's own guest is kept for logout");
  assert.deepEqual(page.ids, ["uid-7"]);
});

test("unverified reply -> unverified state with confirmEmail notice", () => {
  const { auth, cmds, model, book } = setup();
  auth.cb("tok-1");
  cmds.onReply({ t: "auth", k: "unverified" });
  assert.equal(model.get().state, "unverified");
  assert.equal(model.get().notice, "account.confirmEmail");
  assert.equal(book.mine().kind, "guest", "an unconfirmed email plays as a guest (D3)");
  const v = viewOf(model.get());
  assert.equal(v.tpl, "accountNoticeTpl");
  assert.deepEqual(v.buttons, ["resend", "logout"]);
});

test("bad / busy / off replies -> a notice, the tab stays a guest", () => {
  for (const [k, key] of [["bad", "account.err.bad"], ["busy", "account.err.busy"], ["off", "account.err.off"]]){
    const { auth, cmds, model } = setup();
    auth.cb("tok-1");
    cmds.onReply({ t: "auth", k });
    assert.equal(model.get().state, "guest", k);
    assert.equal(model.get().notice, key, k);
  }
});

test("logout -> out -> guest entry re-idented", async () => {
  const { auth, cmds, model, book, net, page } = setup();
  auth.cb("tok-1");
  cmds.onReply({ t: "auth", k: "ok", id: "uid-7", key: "acct-key" });
  cmds.run("logout");
  await flush();
  assert.deepEqual(net.sent.at(-1), { t: "logout" });
  assert.ok(auth.calls.some((c) => c[0] === "signOut"), "Firebase signs out too");
  cmds.onReply({ t: "auth", k: "out" });
  assert.equal(model.get().state, "guest");
  assert.deepEqual(book.mine(), { id: "g-1", key: "gk-1", kind: "guest" }, "this tab's own guest (C3)");
  assert.ok(!book.entries().some((e) => e.id === "uid-7"), "the account's ticket is forgotten");
  assert.equal(net.reidents, 1);
  assert.deepEqual(page.ids.at(-1), "g-1");
  assert.equal(page.lobbies, 1, "a logout while seated leaves to the lobby");
  // the token callback's null after signOut changes nothing
  auth.cb(null);
  assert.equal(model.get().state, "guest");
});

test("logout with no own guest -> no entry, the re-ident brings a new guest", () => {
  const { cmds, model, book, net } = setup();
  cmds.onReply({ t: "auth", k: "ok", id: "uid-7", key: "acct-key" });
  book.drop("g-1");
  book.use("uid-7");
  cmds.onReply({ t: "auth", k: "out" });
  assert.equal(book.mine(), null);
  assert.equal(net.reidents, 1);
  assert.equal(model.get().state, "guest");
});

test("evicted tab does not reconnect until playHere", () => {
  const { cmds, net, model, auth, page, clock } = setup();
  cmds.onEvent("evicted");
  assert.equal(model.get().state, "evicted");
  assert.equal(model.get().notice, "account.elsewhere");
  assert.equal(page.lobbies, 1);
  auth.cb("tok-refresh");                 // a token refresh does not take the tab back
  cmds.run("profile");
  clock.run(60000);
  assert.equal(net.opens, 0);
  assert.equal(net.sent.length, 0);
  cmds.onReply({ t: "auth", k: "ok", id: "uid-7", key: "acct-key" });   // late, in flight
  assert.equal(model.get().state, "evicted");
  cmds.run("playHere");
  assert.equal(net.opens, 1);
  assert.equal(page.here, 1);
  assert.equal(model.get().state, "guest");
  assert.equal(model.get().notice, null);
});

test("an evicted account tab goes back to account on playHere", () => {
  const { cmds, model } = setup();
  cmds.onReply({ t: "auth", k: "ok", id: "uid-7", key: "acct-key" });
  cmds.onEvent("evicted");
  cmds.onEvent("evicted");                // every socket of the tab says it
  cmds.run("playHere");
  assert.equal(model.get().state, "account");
});

test("the id event: an account whose ticket ran out plays as a guest", () => {
  const { cmds, model, book } = setup();
  cmds.onReply({ t: "auth", k: "ok", id: "uid-7", key: "acct-key" });
  book.drop("uid-7"); book.use("g-1");
  cmds.onEvent("id");
  assert.equal(model.get().state, "guest");
});

test("login by email calls the port; a Firebase error is a notice", async () => {
  const { cmds, auth, model } = setup();
  cmds.run("open");
  assert.equal(viewOf(model.get()).tpl, "accountFormTpl");
  auth.fail = "auth/wrong-password";
  cmds.run("login", { email: "a@b.c", pass: "secret1" });
  assert.equal(model.get().state, "signingIn");
  await flush();
  assert.deepEqual(auth.calls[0], ["signInEmail", "a@b.c", "secret1"]);
  assert.equal(model.get().state, "guest");
  assert.equal(model.get().notice, "account.err.wrong");
  assert.ok(!JSON.stringify(model.get()).includes("secret1"), "the password is never kept");
  auth.fail = "auth/popup-closed-by-user";
  cmds.run("google");
  await flush();
  assert.equal(auth.calls[1][0], "signInGoogle");
  assert.equal(model.get().notice, null, "a closed popup is no error");
});

test("every button the login form shows runs a command (the Google button did nothing)", async () => {
  const { cmds, auth, model } = setup();
  cmds.run("open");
  for (const x of viewOf(model.get()).buttons){
    const before = auth.calls.length + JSON.stringify(model.get());
    cmds.run(x, x === "reset" ? { email: "a@b.c" } : { email: "a@b.c", pass: "secret1" });
    await flush();
    assert.notEqual(auth.calls.length + JSON.stringify(model.get()), before, "button " + x + " did nothing");
    cmds.run("open");
  }
  assert.ok(auth.calls.some((c) => c[0] === "signInGoogle"), "the Google button signs in with Google");
});

test("signup, reset and resend call the port", async () => {
  const { cmds, auth, model } = setup();
  cmds.run("signup", { email: "a@b.c", pass: "secret1" });
  await flush();
  cmds.run("reset", { email: "a@b.c" });
  await flush();
  assert.equal(model.get().notice, "account.resetSent");
  cmds.onReply({ t: "auth", k: "unverified" });
  cmds.run("resend");
  await flush();
  assert.deepEqual(auth.calls.map((c) => c[0]), ["signUpEmail", "resetPassword", "resendConfirm"]);
  assert.equal(model.get().notice, "account.confirmSent");
});

test("profile -> {t:'profile'}; the reply's stats are the record", () => {
  const { cmds, net, model } = setup();
  cmds.onReply({ t: "auth", k: "ok", id: "uid-7", key: "acct-key" });
  cmds.run("profile");
  assert.deepEqual(net.sent.at(-1), { t: "profile" });
  const stats = { games: 3, wins: 1, deaths: 2, conquests: 0, defended: 0, transitsPaid: 0, transitsEarned: 4 };
  cmds.onReply({ t: "profile", p: { stats, history: [] } });
  const v = viewOf(model.get());
  assert.equal(v.tpl, "accountProfileTpl");
  assert.equal(v.stats.length, 7);
  assert.deepEqual(v.stats[0], { key: "account.stat.games", n: 3 });
  assert.deepEqual(v.stats.at(-1), { key: "account.stat.transitsEarned", n: 4 });
});

test("firebase error codes map to lang keys, unknown -> account.err.other", () => {
  assert.equal(FIREBASE_ERR["auth/wrong-password"], "account.err.wrong");
  assert.equal(FIREBASE_ERR["auth/user-not-found"], "account.err.wrong");
  assert.equal(FIREBASE_ERR["auth/email-already-in-use"], "account.err.taken");
  assert.equal(FIREBASE_ERR["auth/weak-password"], "account.err.weak");
  assert.equal(FIREBASE_ERR["auth/too-many-requests"], "account.err.busy");
  assert.equal(FIREBASE_ERR["auth/popup-closed-by-user"], null);
  assert.equal(errKey("auth/wrong-password"), "account.err.wrong");
  assert.equal(errKey("auth/popup-closed-by-user"), null);
  assert.equal(errKey("auth/something-new"), "account.err.other");
  assert.equal(errKey(undefined), "account.err.other");
  assert.equal(errKey("toString"), "account.err.other");
});

test("guests are never asked: a guest sees one small button; no login -> nothing", () => {
  const m = new AccountModel({ canLogin: true });
  assert.deepEqual(viewOf(m.get()), { tpl: "accountPanelTpl", notice: null, buttons: ["open"] });
  const none = new AccountModel({ canLogin: false });
  assert.equal(viewOf(none.get()), null);
  none.set({ state: "evicted", notice: "account.elsewhere" });
  assert.deepEqual(viewOf(none.get()).buttons, ["playHere"], "the eviction notice shows without login too");
});

test("none-auth does nothing and never calls back", async () => {
  const a = createNoneAuth();
  assert.equal(a.available, false);
  let called = false;
  a.onToken(() => { called = true; });
  for (const n of ["signInGoogle", "signInEmail", "signUpEmail", "resetPassword", "resendConfirm", "signOut"])
    await a[n]();
  assert.equal(a.user(), null);
  assert.equal(called, false);
});

test("firebase-auth over a fake SDK: tokens, sign-up sends the confirmation, a failed load rejects", async () => {
  const calls = [], urls = [];
  let tokenCb = null;
  const user = { emailVerified: false, getIdToken: async () => "tok-9" };
  const fb = {
    getAuth: (app) => ({ app, currentUser: user }),
    onIdTokenChanged: (auth, cb) => { tokenCb = cb; },
    createUserWithEmailAndPassword: async (auth, e, p) => { calls.push(["create", e, p]); return { user }; },
    sendEmailVerification: async (u) => { calls.push(["verify", u === user]); },
    signInWithEmailAndPassword: async () => { const e = new Error("x"); e.code = "auth/wrong-password"; throw e; },
  };
  const app = { initializeApp: (c) => ({ c }) };
  const load = async (u) => { urls.push(u); return u.endsWith("firebase-app.js") ? app : fb; };
  const a = createFirebaseAuth({ apiKey: "public" }, { load });
  assert.equal(a.available, true);
  assert.deepEqual(urls, ["https://www.gstatic.com/firebasejs/" + FIREBASE_SDK + "/firebase-app.js",
                          "https://www.gstatic.com/firebasejs/" + FIREBASE_SDK + "/firebase-auth.js"]);
  const got = [];
  a.onToken((t) => got.push(t));
  await a.signUpEmail("a@b.c", "secret1");
  assert.deepEqual(calls, [["create", "a@b.c", "secret1"], ["verify", true]]);
  await tokenCb(user);
  await tokenCb(null);
  assert.deepEqual(got, ["tok-9", null]);
  await assert.rejects(a.signInEmail("a@b.c", "bad"), (e) => e.code === "auth/wrong-password");
  const off = createFirebaseAuth({}, { load: async () => { throw new Error("offline"); } });
  await assert.rejects(off.signOut(), (e) => e.code === "auth/sdk");
});

// ---- AccountLine: the account socket ----

class FakeWS {
  static all = [];
  constructor(url){ this.url = url; this.sent = []; this.readyState = 0; FakeWS.all.push(this); }
  send(s){ this.sent.push(JSON.parse(s)); }
  close(){ this.readyState = 3; if (this.onclose) this.onclose(); }
  opened(){ this.readyState = 1; this.onopen(); }
  hear(m){ this.onmessage({ data: JSON.stringify(m) }); }
}

function lineSetup(){
  FakeWS.all = [];
  const book = newBook();
  book.adopt({ id: "g-1", key: "gk-1", kind: "guest" });
  const ids = new IdClient({ book, fetch: async () => ({ ok: false, status: 500 }) });
  const got = [];
  const line = new AccountLine({ url: "ws://x/room", WebSocket: FakeWS, hooks: ids.relayHooks(),
                                 onMsg: (m) => got.push(m) });
  return { line, ids, book, got };
}

test("AccountLine: ident first, the auth waits for the ident answer", () => {
  const { line, got } = lineSetup();
  line.send({ t: "auth", token: "tok", tab: "t" });
  assert.equal(FakeWS.all.length, 1, "a send opens the line");
  const ws = FakeWS.all[0];
  ws.opened();
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident"]);
  assert.equal(ws.sent[0].id, "g-1");
  ws.hear({ t: "ident", k: "ok", id: "g-1" });
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident", "auth"]);
  ws.hear({ t: "auth", k: "ok", id: "u", key: "k" });
  ws.hear({ t: "home", code: "x" });
  assert.deepEqual(got, [{ t: "auth", k: "ok", id: "u", key: "k" }], "only auth and profile replies pass");
});

test("AccountLine: reident sends ident again and holds the next sends", () => {
  const { line } = lineSetup();
  line.send({ t: "logout" });
  const ws = FakeWS.all[0];
  ws.opened(); ws.hear({ t: "ident", k: "ok", id: "g-1" });
  line.reident();
  line.send({ t: "profile" });
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident", "logout", "ident"]);
  ws.hear({ t: "ident", k: "ok", id: "g-1" });
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident", "logout", "ident", "profile"]);
});

test("players-admin T8 fix 1: AccountLine after banned drops the held messages and never reconnects by itself", () => {
  const { line, ids } = lineSetup();
  let banned = 0;
  ids.on("banned", () => { banned++; });
  line.send({ t: "auth", token: "tok", tab: "t" });
  const ws = FakeWS.all[0];
  ws.opened();
  ws.hear({ t: "ident", k: "banned" });
  assert.equal(banned, 1);
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident"], "the held auth is dropped, not flushed");
  assert.equal(ws.readyState, 3, "the line closed its socket");
  assert.equal(FakeWS.all.length, 1, "no new socket");
});

test("AccountLine: after elsewhere it never reconnects by itself; open() does", () => {
  const { line, ids } = lineSetup();
  let evicted = 0;
  ids.on("evicted", () => { evicted++; });
  line.send({ t: "auth", token: "tok", tab: "t" });
  const ws = FakeWS.all[0];
  ws.opened();
  ws.hear({ t: "ident", k: "elsewhere" });
  assert.equal(evicted, 1);
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident"], "the held auth is dropped");
  ws.close();
  assert.equal(FakeWS.all.length, 1);
  line.open();
  assert.equal(FakeWS.all.length, 2, "Play here opens a new line");
  FakeWS.all[1].opened();
  assert.deepEqual(FakeWS.all[1].sent.map((m) => m.t), ["ident"]);
});

test("AccountLine: a socket that closed drops its queue; the next send opens anew", () => {
  const { line } = lineSetup();
  line.send({ t: "profile" });
  FakeWS.all[0].close();
  line.send({ t: "profile" });
  assert.equal(FakeWS.all.length, 2);
  const ws = FakeWS.all[1];
  ws.opened(); ws.hear({ t: "ident", k: "ok", id: "g-1" });
  assert.deepEqual(ws.sent.map((m) => m.t), ["ident", "profile"]);
});

// ---- keys and templates ----

test("every account.* key the view uses exists in en.js", () => {
  const dir = new URL("../src/app/account/", import.meta.url).pathname;
  const used = new Set();
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".js"))){
    const s = readFileSync(dir + f, "utf8");
    for (const m of s.matchAll(/"(account\.[\w.]*\w)"/g)) used.add(m[1]);
  }
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const m of page.matchAll(/data-t(?:-placeholder)?="(account\.[\w.]+)"/g)) used.add(m[1]);
  for (const k of ["account.login", "account.google", "account.email", "account.password",
    "account.signup", "account.forgot", "account.resetSent", "account.confirmEmail", "account.resend",
    "account.logout", "account.elsewhere", "account.playHere", "account.profile",
    "account.err.wrong", "account.err.taken", "account.err.weak", "account.err.busy", "account.err.other"])
    used.add(k);
  for (const s of ["games", "wins", "deaths", "conquests", "defended", "transitsPaid", "transitsEarned"])
    used.add("account.stat." + s);
  assert.ok(used.size >= 25, "the scan found the keys (" + used.size + ")");
  assert.deepEqual([...used].filter((k) => !(k in en)), []);
  assert.equal(en["account.login"], "Log in");
  assert.equal(en["account.elsewhere"], "You are playing in another tab or device.");
  assert.equal(en["account.confirmEmail"], "Confirm your email to keep your maze. Until then you play as a guest.");
});

test("index.html has the four account templates", () => {
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const id of ["accountPanelTpl", "accountFormTpl", "accountProfileTpl", "accountNoticeTpl"])
    assert.match(page, new RegExp('<template id="' + id + '">'), id);
  // the password field is a password input, never sent in a URL (no form action)
  assert.match(page, /type="password"/);
  assert.doesNotMatch(page, /<form[^>]*action=/);
});

test("the Firebase adapter pins an exact SDK version from gstatic", () => {
  const s = readFileSync(new URL("../src/adapters/auth-firebase/firebase-auth.js", import.meta.url), "utf8");
  assert.match(s, /export const FIREBASE_SDK = "\d+\.\d+\.\d+";/);
  assert.match(s, /https:\/\/www\.gstatic\.com\/firebasejs\/\$\{FIREBASE_SDK\}\/firebase-auth\.js/);
  assert.doesNotMatch(s, /firestore/i, "the browser never talks to Firestore (C2)");
  const nums = readFileSync(new URL("../src/config/numbers.js", import.meta.url), "utf8");
  assert.doesNotMatch(nums, /FIREBASE/);
});

// ---- fix round 1: a login is never left hanging in "Logging in…" ----

// setup() with the port's token-failure callback kept (a.failed)
function stuckSetup(state){
  const book = newBook();
  book.adopt({ id: "g-1", key: "gk-1", kind: "guest" });
  const model = new AccountModel({ canLogin: true, state });
  const auth = fakeAuth(), net = fakeNet();
  auth.onToken = (cb, failed) => { auth.cb = cb; auth.failed = failed; };
  const page = { ids: [], lobbies: 0, here: 0,
                 useId(id){ this.ids.push(id); }, toLobby(){ this.lobbies++; }, playHere(){ this.here++; } };
  const cmds = new AccountCommands({ model, auth, net, book, page });
  return { model, auth, net, book, page, cmds };
}

test("a dropped auth on the line takes 'Logging in…' back to guest with account.err.other", () => {
  const { model, auth, cmds } = stuckSetup();
  cmds.run("open");
  auth.cb("tok");
  assert.equal(model.get().state, "signingIn");
  cmds.onDrop([{ t: "auth", token: "tok", tab: "t" }]);
  assert.equal(model.get().state, "guest");
  assert.equal(model.get().notice, "account.err.other");
  assert.ok(viewOf(model.get()).buttons.length > 0, "the panel has a way out");
});

test("a dropped auth while unverified goes back to unverified", () => {
  const { model, auth, cmds } = stuckSetup();
  model.set({ state: "unverified", notice: "account.confirmEmail" });
  auth.cb("tok");
  assert.equal(model.get().state, "signingIn");
  cmds.onDrop([{ t: "auth", token: "tok", tab: "t" }]);
  assert.deepEqual([model.get().state, model.get().notice], ["unverified", "account.err.other"]);
});

test("the port's token failure after a popup sign-in goes back with account.err.other", async () => {
  const { model, auth, cmds } = stuckSetup();
  cmds.run("google");
  await flush();
  assert.equal(model.get().state, "signingIn");
  auth.failed(new Error("network"));
  assert.deepEqual([model.get().state, model.get().notice], ["guest", "account.err.other"]);
});

test("a drop or token failure outside 'Logging in…' changes nothing", () => {
  const { model, cmds, auth } = stuckSetup("account");
  cmds.onDrop([{ t: "profile" }]);
  auth.failed(new Error("x"));
  assert.deepEqual([model.get().state, model.get().notice], ["account", null]);
});

test("an evicted tab stays silent on a drop or a token failure", () => {
  const { model, cmds, auth, net } = stuckSetup();
  auth.cb("tok");
  cmds.onEvent("evicted");
  cmds.onDrop([{ t: "auth" }]);
  auth.failed(new Error("x"));
  assert.deepEqual([model.get().state, model.get().notice], ["evicted", "account.elsewhere"]);
  assert.equal(net.sent.length, 1);
});

function dropLine(WS = FakeWS){
  FakeWS.all = [];
  const book = newBook();
  book.adopt({ id: "g-1", key: "gk-1", kind: "guest" });
  const ids = new IdClient({ book, fetch: async () => ({ ok: false, status: 500 }) });
  const drops = [];
  const line = new AccountLine({ url: "ws://x/room", WebSocket: WS, hooks: ids.relayHooks(),
                                 onMsg: () => {}, onDrop: (lost) => drops.push(lost.map((m) => m.t)) });
  return { line, drops };
}

test("AccountLine: a socket that cannot be made reports the held message", () => {
  const { line, drops } = dropLine(class { constructor(){ throw new Error("bad url"); } });
  line.send({ t: "auth", token: "tok", tab: "t" });
  assert.deepEqual(drops, [["auth"]]);
});

test("AccountLine: closing before the ident answer reports the held auth", () => {
  const { line, drops } = dropLine();
  line.send({ t: "auth", token: "tok", tab: "t" });
  FakeWS.all[0].opened();
  FakeWS.all[0].close();
  assert.deepEqual(drops, [["auth"]]);
});

test("AccountLine: closing after the auth went out but before its answer reports it", () => {
  const { line, drops } = dropLine();
  line.send({ t: "auth", token: "tok", tab: "t" });
  const ws = FakeWS.all[0];
  ws.opened(); ws.hear({ t: "ident", k: "ok", id: "g-1" });
  ws.close();
  assert.deepEqual(drops, [["auth"]]);
});

test("AccountLine: an answered message, close(), or elsewhere report nothing", () => {
  const { line, drops } = dropLine();
  line.send({ t: "auth", token: "tok", tab: "t" });
  let ws = FakeWS.all[0];
  ws.opened(); ws.hear({ t: "ident", k: "ok", id: "g-1" });
  ws.hear({ t: "auth", k: "ok", id: "u", key: "k" });
  ws.close();
  line.send({ t: "profile" });
  line.close();
  line.send({ t: "auth", token: "tok", tab: "t" });
  ws = FakeWS.all[FakeWS.all.length - 1];
  ws.opened(); ws.hear({ t: "ident", k: "elsewhere" });
  assert.deepEqual(drops, []);
});

test("firebase-auth: a getIdToken failure is reported, not swallowed", async () => {
  let tokenCb = null;
  const fb = { getAuth: () => ({}), onIdTokenChanged: (auth, cb) => { tokenCb = cb; } };
  const load = async (u) => (u.endsWith("firebase-app.js") ? { initializeApp: () => ({}) } : fb);
  const a = createFirebaseAuth({}, { load });
  const got = [], fails = [];
  a.onToken((t) => got.push(t), (e) => fails.push(e.message));
  await flush();
  await tokenCb({ getIdToken: async () => { throw new Error("network"); } });
  assert.deepEqual(got, []);
  assert.deepEqual(fails, ["network"]);
});
