// lan-play.test.mjs — the dev compose for play on the home network
// (owner, 2026-11-21): the game and the login reachable from other devices,
// the login address following the page's own host, accounts and the world
// kept across restarts, and one guest-id key per machine (kept out of git).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createFirebaseAuth } from "../src/adapters/auth-firebase/firebase-auth.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => (fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), "utf8") : "");
const y = read("deploy/compose.dev.yml");
function service(name) {
  const m = y.match(new RegExp("\\n  " + name + ":\\n([\\s\\S]*?)(?=\\n  [a-z_]+:\\n|\\n[a-z]|$)"));
  return m ? m[1] : "";
}

test("the game and the login are open to the home network; the database is not", () => {
  const emu = service("emulators"), relay = service("relay");
  assert.match(relay, /- "8787:8787"/);
  assert.match(emu, /- "9099:9099"/);
  assert.match(emu, /- "127\.0\.0\.1:8080:8080"/);
});

test("the page's login address follows the host the page was opened from", async () => {
  const seen = [];
  const fb = { getAuth: () => ({}), connectAuthEmulator: (a, url) => seen.push(url), signOut: async () => {} };
  const load = async (u) => (u.endsWith("firebase-app.js") ? { initializeApp: (c) => c } : fb);
  const win = { location: { hostname: "192.168.1.20" }, addEventListener(){} };
  await createFirebaseAuth({ emulator: "http://{host}:9099" }, { load, win }).signOut();
  assert.deepEqual(seen, ["http://192.168.1.20:9099"]);
  // no window: this machine
  seen.length = 0;
  await createFirebaseAuth({ emulator: "http://{host}:9099" }, { load }).signOut();
  assert.deepEqual(seen, ["http://127.0.0.1:9099"]);
});

test("accounts and the world survive a restart of the emulators", () => {
  const emu = service("emulators");
  assert.match(emu, /--export-on-exit=\/srv\/data\/save/);
  assert.match(emu, /--import=\/srv\/data\/save/);
  assert.match(emu, /- emulator-data:\/srv\/data/);
  assert.match(emu, /stop_grace_period:/);
  assert.match(y, /\nvolumes:\n  emulator-data:/);
  assert.match(read("deploy/Dockerfile.emulators"), /mkdir -p \/srv\/deploy \/srv\/data/);
});

test("the guest-id key comes from a local file that git ignores, made by dev-up", () => {
  const relay = service("relay");
  assert.match(relay, /env_file:\n\s+- path: \.\/dev\.env\n\s+required: false/);
  assert.match(read(".gitignore"), /^deploy\/dev\.env$/m);
  const up = read("deploy/dev-up.sh");
  assert.match(up, /dev\.env/);
  assert.match(up, /openssl rand/);
  assert.match(up, /compose -f "?\$?[^\n]*compose\.dev\.yml"? up -d --build/);
});
