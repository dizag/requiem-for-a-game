// admin-auth.test.mjs — players-admin Task 3: the admin page's Google sign-in.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pickAdminAuth, freshToken } from "../src/app/admin/admin-auth.js";
import { openAdmin } from "../src/adapters/net-relay/admin-socket.js";
import { createRelayNet } from "../src/adapters/net-relay/relay-net.js";
import { t } from "../src/lang/index.js";

test("pickAdminAuth: 404 -> null; 200 -> createAuth got the config", async () => {
  const made = [];
  const createAuth = (cfg) => { made.push(cfg); return { auth: true }; };
  assert.equal(await pickAdminAuth({ fetchFn: async () => ({ ok: false, status: 404 }), createAuth }), null);
  assert.equal(await pickAdminAuth({ fetchFn: async () => { throw new Error("net"); }, createAuth }), null);
  assert.deepEqual(made, []);
  const cfg = { apiKey: "k", projectId: "p" };
  const a = await pickAdminAuth({ fetchFn: async (u) => { assert.equal(u, "/auth-config"); return { ok: true, json: async () => cfg }; }, createAuth });
  assert.deepEqual(a, { auth: true });
  assert.deepEqual(made, [cfg]);
});

test("freshToken: skips a signed-out null, resolves the first token; rejects 'popup' on failed", async () => {
  const ok = { onToken(cb){ queueMicrotask(() => { cb(null); cb("T1"); cb("T2"); }); } };
  assert.equal(await freshToken(ok), "T1");
  const bad = { onToken(cb, failed){ failed(new Error("sdk")); } };
  await assert.rejects(freshToken(bad), (e) => e === "popup");
});

test("openAdmin sends exactly {t:'admin', token} and no pass key", async () => {
  const sent = [];
  class WS { constructor(){ setTimeout(() => this.onopen(), 0); } send(s){ sent.push(s); } close(){} }
  const p = openAdmin({ url: "u", token: "T", WebSocket: WS, onRooms(){}, onClose(){} });
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(sent.length, 1);
  assert.deepEqual(JSON.parse(sent[0]), { t: "admin", token: "T" });
  assert.equal(sent[0].includes("pass"), false);
  p.catch(() => {});
});

test("relay-net keeps o.admin as adminToken and sends it as token", async () => {
  const sent = [];
  class WS { constructor(){ this.readyState = 1; setTimeout(() => this.onopen && this.onopen(), 0); }
    send(s){ sent.push(JSON.parse(s)); } close(){} }
  const net = createRelayNet({ url: "ws://x/room", id: "", admin: "T", rulesHex: "00000000", plugins: [], WebSocket: WS });
  net.onResume(() => {});
  net.open("ROOM", { watch: true, nick: "" }).catch(() => {});
  await new Promise((r) => setTimeout(r, 20));
  const f = sent.find((m) => m.t === "admin");
  assert.deepEqual(f, { t: "admin", token: "T" });
});

test("the admin login template has no password input; it has the Google button and a polite status", () => {
  const html = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
  const tpl = html.match(/<template id="admLoginTpl">[\s\S]*?<\/template>/)[0];
  assert.doesNotMatch(tpl, /type="password"/);
  assert.match(tpl, /<button[^>]*data-act="google"/);
  assert.match(tpl, /aria-live="polite"/);
});

test("the admin login texts", () => {
  assert.equal(t("admin.login.go"), "Sign in with Google");
  assert.equal(t("admin.why.popup"), "The Google window was closed.");
  assert.doesNotMatch(t("admin.why.off"), /PAC_ADMIN_PASS/);
});

test("freshToken: many calls register one onToken listener; a later token is served", async () => {
  let n = 0, push;
  const auth = { onToken(cb){ n++; push = cb; } };
  const ps = [freshToken(auth), freshToken(auth), freshToken(auth)];
  push("T1");
  assert.deepEqual(await Promise.all(ps), ["T1", "T1", "T1"]);
  push("T2");
  assert.equal(await freshToken(auth), "T2");
  assert.equal(n, 1);
});

test("openAdmin: the four Players replies reach onMsg whole; an unknown type does not", async () => {
  const got = [];
  let ws;
  class WS { constructor(){ ws = this; setTimeout(() => this.onopen(), 0); } send(){} close(){} }
  const p = openAdmin({ url: "u", token: "T", WebSocket: WS, onRooms(){}, onClose(){}, onMsg: (m) => got.push(m) });
  await new Promise((r) => setTimeout(r, 5));
  const hear = (m) => ws.onmessage({ data: JSON.stringify(m) });
  hear({ t: "admin", ok: true, relay: {} });
  await p;
  const four = [{ t: "adminPlayers", rows: [1] }, { t: "adminVisits", v: 2 }, { t: "adminBan", ok: true }, { t: "adminUnban", ok: true }];
  four.forEach(hear);
  hear({ t: "adminNope" });
  assert.deepEqual(got, four);
});

test("signin failure text is a key", () => {
  assert.equal(t("admin.why.signin"), "Google sign-in failed. Try again.");
});
