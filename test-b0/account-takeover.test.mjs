// account-takeover.test.mjs — containers-login Task 3, fix round 1 (spec
// C1): the newer tab of an id takes the seat over like a reload. Tab A sits
// in a started room; tab B of the same id idents -> A gets {t:"ident",
// k:"elsewhere"} and close 4001, and B's resume of the seat is accepted at
// once — without waiting for A's close handshake (A's client is paused, as
// an unresponsive tab). The relay is a separate process (node
// net-server.js, PAC_PORT=8899; loading it in-process here would read the
// PAC_* environment before admin-feed.test.mjs sets it); only that child
// is killed at the end.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { WebSocket } = require("ws");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const N = require("../src/config/relay-numbers.cjs");
const Core = await import("./fixtures/core.mjs");

const PORT = 8899;
const URL = "ws://127.0.0.1:" + PORT + "/room";
const RULES_HEX = (Core.sessionHash(Core.loadPlugins(Core.STD_PLUGINS)) >>> 0)
  .toString(16).padStart(8, "0");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let relay = null;
const socks = [];
before(async () => {
  const env = { ...process.env, PAC_PORT: String(PORT) };
  delete env.PAC_DATA;
  relay = spawn(process.execPath, ["net-server.js"], { cwd: ROOT, env,
                                                       stdio: ["ignore", "pipe", "pipe"] });
  await new Promise((res, rej) => {
    const to = setTimeout(() => rej(new Error("relay did not start")), 8000);
    relay.stdout.on("data", (b) => {
      if (String(b).includes("HOST SERVER")) { clearTimeout(to); res(); }
    });
    relay.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c)); });
  });
});
after(() => {
  for (const c of socks) { try { c.ws.terminate(); } catch (e) {} }
  if (relay) { relay.removeAllListeners("exit"); relay.kill("SIGKILL"); }
});

function client() {
  return new Promise((res, rej) => {
    const c = { msgs: [], closeCode: null, ws: new WebSocket(URL) };
    socks.push(c);
    c.ws.on("error", rej);
    c.ws.on("message", (b) => { try { c.msgs.push(JSON.parse(b.toString())); } catch (e) {} });
    c.ws.on("close", (code) => { c.closeCode = code; });
    c.send = (m) => c.ws.send(JSON.stringify(m));
    c.ws.on("open", () => res(c));
  });
}
async function waitFor(c, pred, ms = 3000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const m = c.msgs.find(pred);
    if (m) return m;
    await sleep(15);
  }
  return null;
}

test("the newer tab takes the seat over without waiting for the old tab's close", async () => {
  const a = await client();
  a.send({ t: "ident", tab: "A" });
  const fresh = await waitFor(a, (m) => m.t === "ident" && m.k === "new");
  assert.ok(fresh, "no guest id");
  a.send({ t: "create", room: "TAKEOVER", N: 1, proto: 1, rules: RULES_HEX });
  await sleep(100);
  a.send({ t: "start", now: 1 });
  assert.ok(await waitFor(a, (m) => m.t === "welcome"), "no welcome");
  a.send({ t: "I", tick: 0, codes: new Array(20).fill(0) });
  await sleep(100);

  a.ws._socket.pause();          // tab A stops answering: no close handshake
  const b = await client();
  b.send({ t: "ident", id: fresh.id, key: fresh.key, tab: "B" });
  assert.ok(await waitFor(b, (m) => m.t === "ident" && m.k === "ok"), "B not identified");
  b.send({ t: "resume", room: "TAKEOVER", seat: 0, rules: RULES_HEX });
  const bun = await waitFor(b, (m) => m.t === "C" && (m.snap || m.refused));
  assert.ok(bun && bun.snap && bun.seat === 0, "no takeover: " + JSON.stringify(bun));

  a.ws._socket.resume();         // A reads what the relay told it
  assert.ok(await waitFor(a, (m) => m.t === "ident" && m.k === "elsewhere"), "A not told");
  const t0 = Date.now();
  while (a.closeCode === null && Date.now() - t0 < 3000) await sleep(15);
  assert.equal(a.closeCode, N.CLOSE_ELSEWHERE);
});

test("AccountSessions calls onEvicted for each evicted socket, after send and close", () => {
  const { AccountSessions } = require("../server/identity/account-sessions.cjs");
  const log = [];
  const s = new AccountSessions({ send: (ws) => log.push(["send", ws.n]), closeCode: 4001,
                                  onEvicted: (ws) => log.push(["evicted", ws.n]) });
  const sock = (n) => ({ n, close: () => log.push(["close", n]) });
  s.claim("u1", "A", sock(1)); s.claim("u1", "A", sock(2)); s.claim("u1", "B", sock(3));
  assert.deepEqual(log, [["send", 1], ["close", 1], ["evicted", 1],
                         ["send", 2], ["close", 2], ["evicted", 2]]);
});
