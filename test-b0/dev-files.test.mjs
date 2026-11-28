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

test("dev compose uses a demo- project and both emulator hosts", () => {
  const emu = service("emulators"), relay = service("relay");
  assert.ok(emu, "an emulators service");
  assert.ok(relay, "a relay service");
  assert.match(emu, /emulators:start --project demo-pacman --only auth,firestore/);
  assert.match(emu, /"9099:9099"/);   // home network (owner, 2026-11-21)
  assert.match(emu, /"127\.0\.0\.1:8180:8080"/);
  assert.match(relay, /PAC_FIREBASE_PROJECT:\s*"?demo-pacman"?/);
  assert.match(relay, /FIRESTORE_EMULATOR_HOST:\s*"?emulators:8080"?/);
  assert.match(relay, /FIREBASE_AUTH_EMULATOR_HOST:\s*"?emulators:9099"?/);
  assert.match(relay, /"8787:8787"/); // home network (owner, 2026-11-21)
  // the page's web config names the emulator, and only a demo- project
  const web = relay.match(/PAC_FIREBASE_WEB:\s*'(.*)'/);
  assert.ok(web, "PAC_FIREBASE_WEB as one line of JSON in single quotes");
  const cfg = JSON.parse(web[1]);
  assert.equal(cfg.projectId, "demo-pacman");
  assert.match(cfg.emulator, /^http:\/\/\{host\}:9099$/); // the page's host (owner, 2026-11-21)
  // no real project, no credential, no secret in the dev compose
  for (const p of y.matchAll(/(?:--project|PROJECT:|projectId")\s*:?\s*"?([a-z0-9-]+)/g)) {
    assert.match(p[1], /^demo-/, p[0]);
  }
  assert.doesNotMatch(y, /PAC_FIREBASE_CREDENTIALS|secrets:|PAC_ADMIN_PASS|PAC_ID_KEY/);
  // the emulators image pins firebase-tools to an exact version
  const df = read("deploy/Dockerfile.emulators");
  assert.match(df, /^FROM node:24-slim/m);
  assert.match(df, /firebase-tools@\d+\.\d+\.\d+/);
});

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
