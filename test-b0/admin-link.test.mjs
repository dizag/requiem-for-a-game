// admin-link.test.mjs — owner 2026-12-21: the owner's admin icon on the game
// page. The relay's auth "ok" reply carries admin:true only for an owner
// (AdminIdentity over the auth port's verify result; absent for anyone
// else and for an unverified e-mail; the e-mail never goes out). The page's
// AccountCommands tell page.admin(bool) on every "ok" and false on "out";
// the view (hud-dom/admin-link.js) shows or hides the icon link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { AccountModel } from "../src/app/account/model.js";
import { AccountCommands } from "../src/app/account/commands.js";
import { IdBook } from "../src/app/identity/id-book.js";
import { createAdminLink } from "../src/adapters/hud-dom/admin-link.js";
import en from "../src/lang/en.js";

const require = createRequire(import.meta.url);
const { AccountDesk } = require("../server/identity/account-desk.cjs");
const { IdTickets } = require("../server/identity/id-tickets.cjs");
const { AccountSessions } = require("../server/identity/account-sessions.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const { AdminIdentity } = require("../server/admin/admin-identity.cjs");
const N = require("../src/config/relay-numbers.cjs");

// ---- the relay: AccountDesk with an isAdmin hook ----
const OWNER = "owner@example.com", OWNER2 = "second@example.com";
const sock = (cid, kind) => {
  const s = { cid, kind, tab: "t1", readyState: 1, sent: [] };
  s.send = (m) => s.sent.push(JSON.parse(m));
  s.close = () => {};
  return s;
};
const last = (s) => s.sent[s.sent.length - 1];
function desk() {
  const clock = { now: () => 1000 };
  const auth = new FakeAuth({
    tokO: { uid: "u-o", verified: true, email: OWNER, emailVerified: true },
    tokO2: { uid: "u-o2", verified: true, email: OWNER2, emailVerified: true },
    tokP: { uid: "u-p", verified: true, email: "player@example.com", emailVerified: true },
    tokU: { uid: "u-u", verified: true, email: OWNER, emailVerified: false },
  });
  const identity = new AdminIdentity({ email: OWNER + ", " + OWNER2 });
  return new AccountDesk({
    auth, clock, tokenMax: N.TOKEN_MAX, perMin: N.AUTH_PER_MIN,
    tickets: new IdTickets({ key: "throwaway", clock, accountTtlMs: N.ACCOUNT_TICKET_MS, idBytes: N.GUEST_ID_BYTES }),
    sessions: new AccountSessions({ send: (ws, m) => ws.send(JSON.stringify(m)), closeCode: N.CLOSE_ELSEWHERE }),
    profiles: { ensure() {}, seen() {} }, mover: { move: async () => {} },
    isAdmin: (r) => identity.isAdmin(r),
  });
}
const loginAs = async (token) => {
  const ws = sock("g-a", "guest");
  await desk().onAuth(ws, { token, tab: "t1" });
  return ws;
};

test("an owner's login: the ok reply has admin:true, and no e-mail", async () => {
  for (const tok of ["tokO", "tokO2"]) {
    const ws = await loginAs(tok);
    assert.equal(last(ws).k, "ok");
    assert.equal(last(ws).admin, true);
    assert.ok(!JSON.stringify(ws.sent).includes("example.com"), "no e-mail goes out");
  }
});

test("another player's login: no admin field at all", async () => {
  const ws = await loginAs("tokP");
  assert.equal(last(ws).k, "ok");
  assert.equal(Object.hasOwn(last(ws), "admin"), false);
});

test("an owner's e-mail that is not verified: no admin field", async () => {
  const ws = await loginAs("tokU");
  assert.equal(last(ws).k, "ok");
  assert.equal(Object.hasOwn(last(ws), "admin"), false);
});

test("no isAdmin hook: nobody is admin (the default)", async () => {
  const clock = { now: () => 1000 };
  const d = new AccountDesk({
    auth: new FakeAuth({ tokO: { uid: "u-o", verified: true, email: OWNER, emailVerified: true } }),
    clock, tokenMax: N.TOKEN_MAX, perMin: N.AUTH_PER_MIN,
    tickets: new IdTickets({ key: "throwaway", clock, accountTtlMs: N.ACCOUNT_TICKET_MS, idBytes: N.GUEST_ID_BYTES }),
    sessions: new AccountSessions({ send: (ws, m) => ws.send(JSON.stringify(m)), closeCode: N.CLOSE_ELSEWHERE }),
    profiles: { ensure() {}, seen() {} }, mover: { move: async () => {} },
  });
  const ws = sock("g-a", "guest");
  await d.onAuth(ws, { token: "tokO", tab: "t1" });
  assert.equal(Object.hasOwn(last(ws), "admin"), false);
});

// ---- the page: AccountCommands tell page.admin ----
class MemStore {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
}
function page() {
  const book = new IdBook({ local: new MemStore(), session: new MemStore(), makeTab: () => "tab-1" });
  book.adopt({ id: "g-1", key: "gk-1", kind: "guest" });
  const auth = { available: true, onToken() {}, signOut: async () => {} };
  const net = { open() {}, send() {}, reident() {} };
  const seen = [];
  const cmds = new AccountCommands({ model: new AccountModel({ canLogin: true }), auth, net, book,
                                     page: { admin: (on) => seen.push(on) } });
  return { cmds, seen };
}

test("page: admin:true shows; a reply without the flag, or 'out', hides", () => {
  const { cmds, seen } = page();
  cmds.onReply({ t: "auth", k: "ok", id: "u-o", key: "k", admin: true });
  cmds.onReply({ t: "auth", k: "ok", id: "u-o", key: "k" });          // a reconnect without the flag
  cmds.onReply({ t: "auth", k: "ok", id: "u-o", key: "k", admin: true });
  cmds.onReply({ t: "auth", k: "out" });
  cmds.onReply({ t: "auth", k: "ok", id: "u-p", key: "k", admin: "true" }); // not exactly true
  assert.deepEqual(seen, [true, false, true, false, false]);
});

// ---- the view: hud-dom/admin-link.js ----
function fakeLink() {
  const name = { textContent: "" };
  return {
    hidden: true, title: "", name,
    querySelectorAll: (sel) => (sel === "[data-t]" ? [Object.assign(name, { getAttribute: () => "hud.admin" })] : []),
  };
}

test("view: the name comes from the lang file; show / hide toggles hidden", () => {
  const el = fakeLink();
  const link = createAdminLink({ el, t: (k) => en[k] });
  assert.equal(el.hidden, true, "hidden until told");
  assert.equal(el.name.textContent, "Admin");
  assert.equal(el.title, "Admin");
  link.show(true);
  assert.equal(el.hidden, false);
  link.show(false);
  assert.equal(el.hidden, true);
  link.show("yes");
  assert.equal(el.hidden, true, "only exactly true shows it");
});

test("view: no element on the page does nothing", () => {
  const link = createAdminLink({ el: null, t: (k) => k });
  link.show(true);
});

test("index.html: the admin link is hidden by default, beside Settings, named by hud.admin", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const m = html.match(/<a id="adminLink"[^>]*>.*?<\/a>/s);
  assert.ok(m, "the link exists");
  assert.match(m[0], /href="admin\.html"/);
  assert.match(m[0], /\shidden[\s>]/);
  assert.match(m[0], /data-t="hud\.admin"/);
  assert.match(m[0], /<svg[^>]*aria-hidden="true"/);
  assert.equal(en["hud.admin"], "Admin");
});
