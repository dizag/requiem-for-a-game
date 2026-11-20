// startup-config.test.mjs — final fix wave: what the relay refuses at start
// and what it says.
//   secrets: in Firebase mode (PAC_FIREBASE_PROJECT set) a PAC_ID_KEY or
//     PAC_ID_KEY_FILE that is set but empty stops the relay loudly; unset
//     stays a random key per start; without Firebase nothing changes.
//   M8: PAC_FIREBASE_WEB must be a JSON object (a clear startup error
//     otherwise); /auth-config answers GET and HEAD only.
//   M7: the world-load line names the store: Firestore, the file or memory.
// The relays are separate processes on 8904/8905/8906 (the refused ones
// never listen); only these children are killed. Throwaway values only.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { idKeyOf } = require("../server/config/secrets.cjs");
const { webConfigOf } = require("../server/config/web-config.cjs");
const { loadWorld, storeLabelOf } = require("../server/compose/world-load.cjs");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "pac-startup-"));
const WEB = '{"apiKey":"demo-key","projectId":"demo-x"}';
const kids = [];
after(() => { for (const k of kids) { k.removeAllListeners(); k.kill("SIGKILL"); }
              fs.rmSync(TMP, { recursive: true, force: true }); });

const fsOf = (files) => ({ readFileSync: (f) => { if (!(f in files)) throw new Error("no " + f); return files[f]; } });

test("id key: unset is null (random per start), in both modes", () => {
  assert.equal(idKeyOf({}, fsOf({}), true), null);
  assert.equal(idKeyOf({}, fsOf({}), false), null);
});

test("id key: a value or a file's trimmed contents", () => {
  assert.equal(idKeyOf({ PAC_ID_KEY: "abc" }, fsOf({}), true), "abc");
  assert.equal(idKeyOf({ PAC_ID_KEY_FILE: "/k" }, fsOf({ "/k": " def\n" }), true), "def");
});

test("id key: set but empty fails in Firebase mode, never naming a value", () => {
  for (const env of [{ PAC_ID_KEY: "" }, { PAC_ID_KEY_FILE: "/k" }, { PAC_ID_KEY_FILE: "" }]) {
    assert.throws(() => idKeyOf(env, fsOf({ "/k": "  \n" }), true), /PAC_ID_KEY.*empty/);
  }
});

test("id key: set but empty without Firebase stays as today (a random key)", () => {
  assert.equal(idKeyOf({ PAC_ID_KEY: "" }, fsOf({}), false), null);
  assert.equal(idKeyOf({ PAC_ID_KEY_FILE: "/k" }, fsOf({ "/k": "\n" }), false), null);
});

test("web config: empty is none; a JSON object passes as it is; anything else is refused", () => {
  assert.equal(webConfigOf(""), "");
  assert.equal(webConfigOf(WEB), WEB);
  for (const bad of ["{bad", "[1,2]", '"str"', "null", "42"]) {
    assert.throws(() => webConfigOf(bad), /PAC_FIREBASE_WEB/);
  }
});

test("store label: Firestore wins over a data file; else the file; else memory", () => {
  assert.match(storeLabelOf({ projectId: "demo-x", dataPath: "/data/world.json" }), /Firestore demo-x/);
  assert.doesNotMatch(storeLabelOf({ projectId: "demo-x", dataPath: "/data/world.json" }), /world\.json/);
  assert.match(storeLabelOf({ projectId: "", dataPath: "/data/world.json" }), /\/data\/world\.json/);
  assert.equal(storeLabelOf({ projectId: "", dataPath: "" }), "само в паметта");
});

test("loadWorld logs the store's label", async () => {
  const logs = [], was = console.log;
  console.log = (m) => logs.push(m);
  try {
    const nop = { load: () => {} };
    await loadWorld({ store: { loadAll: async () => ({ squares: [], records: [], known: {}, wallets: {} }),
                               loadProfiles: async () => ({}) },
                      homes: nop, records: nop, knowledge: nop, wallets: nop, profiles: nop,
                      registry: { has: () => false }, roomSleep: {}, vacancy: { ownersOfflineFrom: () => {} },
                      clock: { now: () => 0 }, pluginsOf: () => null,
                      storeLabel: storeLabelOf({ projectId: "demo-x", dataPath: "/data/world.json" }) });
  } finally { console.log = was; }
  assert.match(logs.join("\n"), /Firestore demo-x: 0 квадрата/);
});

// ---- the real relay
function relayOf(port, extra) {
  const env = { ...process.env, PAC_PORT: String(port), HOME: TMP, ...extra };
  for (const k of ["PAC_DATA", "PAC_ID_KEY", "PAC_ID_KEY_FILE", "PAC_FIREBASE_CREDENTIALS"]) if (!(k in extra)) delete env[k];
  for (const k of ["PAC_FIREBASE_PROJECT", "PAC_FIREBASE_WEB"]) if (!(k in extra)) delete env[k];
  const k = spawn(process.execPath, ["net-server.js"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  kids.push(k);
  let out = "";
  k.stdout.on("data", (b) => { out += b; }); k.stderr.on("data", (b) => { out += b; });
  return { k, out: () => out };
}
const exitOf = (r) => new Promise((res, rej) => {
  const to = setTimeout(() => rej(new Error("relay did not stop: " + r.out())), 8000);
  r.k.on("exit", (code) => { clearTimeout(to); res(code); });
});
const startOf = (r) => new Promise((res, rej) => {
  const to = setTimeout(() => rej(new Error("relay did not start: " + r.out())), 8000);
  r.k.stdout.on("data", () => { if (r.out().includes("HOST SERVER")) { clearTimeout(to); res(); } });
  r.k.on("exit", (c) => { clearTimeout(to); rej(new Error("relay exited " + c + ": " + r.out())); });
});

test("relay: an empty PAC_ID_KEY in Firebase mode does not start", async () => {
  const r = relayOf(8904, { PAC_FIREBASE_PROJECT: "demo-x", PAC_ID_KEY: "" });
  assert.notEqual(await exitOf(r), 0);
  assert.match(r.out(), /PAC_ID_KEY.*empty/);
});

test("relay: a bad PAC_FIREBASE_WEB does not start", async () => {
  const r = relayOf(8905, { PAC_FIREBASE_WEB: "{not json" });
  assert.notEqual(await exitOf(r), 0);
  assert.match(r.out(), /PAC_FIREBASE_WEB/);
  assert.doesNotMatch(r.out(), /not json/, "the value is not echoed");
});

const ask = (port, method) => new Promise((res, rej) => {
  const q = http.request({ host: "127.0.0.1", port, path: "/auth-config", method }, (s) => {
    let b = ""; s.on("data", (d) => { b += d; }); s.on("end", () => res({ status: s.statusCode, body: b }));
  });
  q.on("error", rej); q.end();
});

test("relay: /auth-config answers GET and HEAD only; the file store is named", async () => {
  const data = path.join(TMP, "world.json");
  const r = relayOf(8906, { PAC_FIREBASE_WEB: WEB, PAC_DATA: data });
  await startOf(r);
  assert.match(r.out(), new RegExp("файл " + data.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.deepEqual(await ask(8906, "GET"), { status: 200, body: WEB });
  assert.deepEqual(await ask(8906, "HEAD"), { status: 200, body: "" });
  for (const m of ["POST", "PUT", "DELETE"]) assert.equal((await ask(8906, m)).status, 405, m);
});
