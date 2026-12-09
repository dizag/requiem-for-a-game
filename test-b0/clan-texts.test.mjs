// clan-texts.test.mjs — every refusal and news key the clans rules can send
// has an English text (the server sends keys, the page shows texts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import en from "../src/lang/en.js";

const dir = new URL("../src/clans/logic/", import.meta.url);
const keys = new Set(readdirSync(dir)
  .flatMap((f) => [...readFileSync(new URL(f, dir), "utf8").matchAll(/"((?:clan|chat)\.[A-Za-z]+)"/g)])
  .map((m) => m[1]));

test("the rules send keys (sanity: the scan finds them)", () => {
  assert.ok(keys.has("clan.noClan") && keys.has("chat.tooFast"));
});

test("every key the rules send has an English text", () => {
  const missing = [...keys].filter((k) => !(k in en));
  assert.deepEqual(missing, []);
});
