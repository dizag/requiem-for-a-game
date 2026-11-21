// raw-ids-switch.test.mjs — owner's answer (2026-11-21): the public server
// never trusts a raw player id from the browser. rawIdsOf(env): PAC_RAW_IDS
// "1" / "0" decides; unset keeps the home default (on only without Firebase).
// The public setup (compose.prod.yml) sets it to "0".
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const { rawIdsOf } = require("../server/config/secrets.cjs");

test("rawIdsOf: the switch wins, unset falls back to no-Firebase", () => {
  assert.equal(rawIdsOf({}), true, "home: no Firebase, no switch");
  assert.equal(rawIdsOf({ PAC_FIREBASE_PROJECT: "p" }), false);
  assert.equal(rawIdsOf({ PAC_RAW_IDS: "0" }), false, "off even without Firebase");
  assert.equal(rawIdsOf({ PAC_RAW_IDS: "1", PAC_FIREBASE_PROJECT: "p" }), true);
  assert.equal(rawIdsOf({ PAC_RAW_IDS: "" }), true, "empty = unset");
});

test("the public setup turns raw ids off", () => {
  const y = fs.readFileSync(new URL("../deploy/compose.prod.yml", import.meta.url), "utf8");
  assert.match(y, /PAC_RAW_IDS:\s*"0"/);
});

test("the relay reads the switch through rawIdsOf", () => {
  const src = fs.readFileSync(new URL("../net-server.js", import.meta.url), "utf8");
  assert.match(src, /const RAW_IDS = rawIdsOf\(process\.env\);/);
});
