// guest-mint-limit.test.mjs — final fix wave I1(a): a socket's {t:"ident"}
// with no key (or a bad one) mints a guest only IDENT_PER_MIN times a minute
// per client address — the same limiter and the same client key
// (X-Forwarded-For's first hop behind nginx) as POST /ident. Past it the
// socket hears {t:"ident", k:"later"} and gets no id. A valid ticket is never
// limited. The relay is a separate process (PAC_PORT=8903, PAC_TRUST_PROXY=1);
// only that child is killed at the end.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { WebSocket } = require("ws");
const { IdentityGate } = require("../server/identity/identity-gate.cjs");
const { IdTickets } = require("../server/identity/id-tickets.cjs");
const { RateLimiter } = require("../server/http/rate-limiter.cjs");
const { clientKeyOf } = require("../server/http/client-key.cjs");
const { buildAccountSide } = require("../server/compose/account-side.cjs");
const N = require("../src/config/relay-numbers.cjs");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

const clock = { now: () => 1000 };
const fakeWs = (addr) => ({ addr, sent: [], send(s) { this.sent.push(JSON.parse(s)); } });
const tickets = () => new IdTickets({ key: "k", clock, accountTtlMs: 1000, idBytes: 16 });

test("client key: the socket address, or X-Forwarded-For's first hop behind a proxy", () => {
  const req = { socket: { remoteAddress: "10.0.0.2" }, headers: { "x-forwarded-for": "1.2.3.4, 10.0.0.9" } };
  assert.equal(clientKeyOf(false)(req), "10.0.0.2");
  assert.equal(clientKeyOf(true)(req), "1.2.3.4");
  assert.equal(clientKeyOf(true)({ socket: { remoteAddress: "10.0.0.2" }, headers: {} }), "10.0.0.2");
  assert.equal(clientKeyOf(undefined)(req), "10.0.0.2");
});

test("gate: past the limit a keyless ident is answered later, per address", () => {
  const t = tickets();
  const guests = new RateLimiter({ clock, perMin: 2 });
  const gate = new IdentityGate({ tickets: t, rawIds: false, idMax: 64, guests });
  const a = [fakeWs("1.1.1.1"), fakeWs("1.1.1.1"), fakeWs("1.1.1.1")];
  for (const ws of a) gate.onIdent(ws, { t: "ident", tab: "t1" });
  assert.deepEqual(a.map((ws) => ws.sent[0].k), ["new", "new", "later"]);
  assert.equal(a[2].cid, undefined);
  assert.equal(a[2].sent[0].id, undefined);
  const other = fakeWs("2.2.2.2");
  gate.onIdent(other, { t: "ident", tab: "t1", id: "g-x", key: "bad" });
  assert.equal(other.sent[0].k, "new");
  // a valid guest ticket is accepted, whatever the limit
  const g = t.issueGuest();
  const back = fakeWs("1.1.1.1");
  gate.onIdent(back, { t: "ident", tab: "t1", id: g.id, key: g.key });
  assert.deepEqual(back.sent[0], { t: "ident", k: "ok", id: g.id, nick: "" });
});

test("account side: the socket mint and POST /ident share one limiter", () => {
  const side = buildAccountSide({ idKey: "k", rawIds: false, clock, idMax: 64, onEvicted: () => {},
                                  store: null });
  for (let i = 0; i < N.IDENT_PER_MIN; i++) side.identity.onIdent(fakeWs("3.3.3.3"), { t: "ident", tab: "t" });
  assert.equal(side.idents.limiter.allow("3.3.3.3"), false);
  const last = fakeWs("3.3.3.3");
  side.identity.onIdent(last, { t: "ident", tab: "t" });
  assert.equal(last.sent[0].k, "later");
});

// ---- the real relay: the socket's address comes from X-Forwarded-For
const PORT = 8903;
let relay = null;
const socks = [];
before(async () => {
  const env = { ...process.env, PAC_PORT: String(PORT), PAC_TRUST_PROXY: "1" };
  for (const k of ["PAC_DATA", "PAC_FIREBASE_PROJECT", "PAC_FIREBASE_WEB"]) delete env[k];
  relay = spawn(process.execPath, ["net-server.js"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    relay.stdout.on("data", (b) => { if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); } });
    relay.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
});
after(() => {
  for (const ws of socks) { try { ws.terminate(); } catch (e) {} }
  if (relay) { relay.removeAllListeners("exit"); relay.kill("SIGKILL"); }
});

function identOnce(xff) {
  return new Promise((res, rej) => {
    const ws = new WebSocket("ws://127.0.0.1:" + PORT + "/room", { headers: { "x-forwarded-for": xff } });
    socks.push(ws);
    const to = setTimeout(() => rej(new Error("no ident reply")), 3000);
    ws.on("error", rej);
    ws.on("message", (b) => {
      const m = JSON.parse(String(b));
      if (m.t === "ident") { clearTimeout(to); ws.close(); res(m); }
    });
    ws.on("open", () => ws.send(JSON.stringify({ t: "ident", tab: "tab-1" })));
  });
}

test("relay: the socket mint is limited per X-Forwarded-For client", async () => {
  const kinds = [];
  for (let i = 0; i <= N.IDENT_PER_MIN; i++) kinds.push((await identOnce("9.9.9.9")).k);
  assert.deepEqual(kinds.slice(0, N.IDENT_PER_MIN), Array(N.IDENT_PER_MIN).fill("new"));
  assert.equal(kinds[N.IDENT_PER_MIN], "later");
  assert.equal((await identOnce("8.8.8.8")).k, "new");
});
