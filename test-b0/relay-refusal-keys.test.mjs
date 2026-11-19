// relay-refusal-keys.test.mjs — every refusal key the relay can send exists
// in the English language file (final review I1). The join steps return
// their refusal as { refuse: "refused.X" } (server/join/steps-*.cjs), which
// the refuse(ws, "…") scan in lang.test.mjs does not see; this test scans
// both shapes, plus every "refused.X" literal under server/ (a key picked in
// a ternary, as the fee step does) and the wallet's own refusal, which the
// fee step passes on. Each scan has a floor, so a scan that silently stops
// matching fails instead of passing on nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { KEYS } from "../src/lang/index.js";

const ROOT = new URL("../", import.meta.url).pathname;
const SERVER = readdirSync(ROOT + "server", { recursive: true })
  .filter((n) => n.endsWith(".cjs")).sort().map((n) => "server/" + n);
const read = (f) => readFileSync(ROOT + f, "utf8");
const scan = (files, re) => files.flatMap((f) => [...read(f).matchAll(re)].map((m) => [f, m[1]]));
const missing = (found) => found.filter(([, k]) => !KEYS.includes(k)).map(([f, k]) => f + ": " + k);

test("the join steps' { refuse: \"…\" } keys are in en", () => {
  const found = scan(SERVER, /\brefuse\s*:\s*"([^"]*)"/g);
  // today: 13 (steps-entry 3, steps-envelope 7, steps-room 3)
  assert.ok(found.length >= 13, "the scan found the steps' refusals (" + found.length + ")");
  const keys = new Set(found.map(([, k]) => k));
  for (const k of ["refused.via", "refused.codeTaken", "refused.ended", "refused.proto",
                   "refused.worldOpts"]) assert.ok(keys.has(k), "the scan sees " + k);
  assert.deepEqual(missing(found), []);
});

test("every \"refused.…\" literal under server/ is in en", () => {
  const found = scan(SERVER, /"(refused\.[^"]*)"/g);
  // today: 36, among them the fee step's ternary key refused.fee
  assert.ok(found.length >= 36, "the scan found the relay's refusal literals (" + found.length + ")");
  assert.ok(found.some(([, k]) => k === "refused.fee"), "the scan sees refused.fee");
  assert.deepEqual(missing(found), []);
});

test("the wallet's own refusal, sent by the fee step, is in en", () => {
  const found = scan(["relay-wallet.cjs"], /"(refused\.[^"]*)"/g);
  assert.ok(found.length >= 1, "the scan found the wallet's refusals (" + found.length + ")");
  assert.deepEqual(missing(found), []);
});
