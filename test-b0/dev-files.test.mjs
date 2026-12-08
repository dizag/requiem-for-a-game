// dev-files.test.mjs — containers-login Task 14: the dev compose with the
// Firebase emulators (deploy/compose.dev.yml, firebase.json), checked as
// files only: no docker needed. Plus the page's auth adapter on the
// emulator and dev-smoke's usage.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { createFirebaseAuth } from "../src/adapters/auth-firebase/firebase-auth.js";

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => (fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), "utf8") : "");
const y = read("deploy/compose.dev.yml");

// the block of one compose service: from "  name:" to the next service
function service(name) {
  const m = y.match(new RegExp("\\n  " + name + ":\\n([\\s\\S]*?)(?=\\n  [a-z_]+:\\n|\\n[a-z]|$)"));
  return m ? m[1] : "";
}

test("firebase.json points rules at deploy/firestore.rules", () => {
  const fj = JSON.parse(read("firebase.json") || "{}");
  assert.equal(fj.firestore && fj.firestore.rules, "deploy/firestore.rules");
  assert.ok(fs.existsSync(path.join(ROOT, fj.firestore.rules)));
  assert.equal(fj.emulators.auth.port, 9099);
  assert.equal(fj.emulators.firestore.port, 8080);
  // reachable from the relay's container, not only inside the emulators'
  assert.equal(fj.emulators.auth.host, "0.0.0.0");
  assert.equal(fj.emulators.firestore.host, "0.0.0.0");
});

test("docs/server.md has a Dev section with the compose and the smoke", () => {
  const docs = read("docs/server.md");
  assert.match(docs, /\n## Dev\b/);
  assert.match(docs, /docker compose -f deploy\/compose\.dev\.yml up/);
  assert.match(docs, /node tools\/dev-smoke\.cjs --url ws:\/\/127\.0\.0\.1:8787\/room/);
  assert.match(docs, /docker compose -f deploy\/compose\.dev\.yml down -v/);
});

// a fake SDK: what initializeApp got and whether connectAuthEmulator ran
function fakeSdk() {
  const seen = { config: null, emulator: [] };
  const app = { initializeApp: (c) => { seen.config = c; return { c }; } };
  const fb = {
    getAuth: (a) => ({ a }),
    connectAuthEmulator: (auth, url, opts) => { seen.emulator.push([url, opts]); },
    signOut: async () => {},
  };
  const load = async (u) => (u.endsWith("firebase-app.js") ? app : fb);
  return { seen, load };
}

test("firebase-auth connects to the auth emulator only when the web config carries emulator", async () => {
  const on = fakeSdk();
  const a = createFirebaseAuth({ apiKey: "k", projectId: "demo-pacman", emulator: "http://127.0.0.1:9099" },
                               { load: on.load });
  await a.signOut();
  assert.deepEqual(on.seen.emulator, [["http://127.0.0.1:9099", { disableWarnings: true }]]);
  assert.deepEqual(on.seen.config, { apiKey: "k", projectId: "demo-pacman" }, "emulator is not app config");
  const off = fakeSdk();
  const b = createFirebaseAuth({ apiKey: "k" }, { load: off.load });
  await b.signOut();
  assert.deepEqual(off.seen.emulator, []);
  assert.deepEqual(off.seen.config, { apiKey: "k" });
});

test("dev-smoke refuses bad usage without echoing the value", async () => {
  const { devSmoke, EXIT } = require("../tools/dev-smoke.cjs");
  for (const argv of [[], ["--url"], ["--bogus", "s3cret"]]) {
    await assert.rejects(devSmoke({ argv, env: {} }), (e) => {
      assert.equal(e.code, EXIT.FAIL);
      assert.match(e.message, /^usage: node tools\/dev-smoke\.cjs/);
      assert.doesNotMatch(e.message, /s3cret/);
      return true;
    });
  }
});
