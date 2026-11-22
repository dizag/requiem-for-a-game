// lang.test.mjs — the language file: t(key, args) looks the key up in the
// chosen language, then in English, then returns the key itself. The chosen
// language is module state, so every test sets it first.
import { test } from "node:test";
import assert from "node:assert/strict";
import { t, setLang, KEYS } from "../src/lang/index.js";
import en from "../src/lang/en.js";
import bg from "../src/lang/bg.js";

test("English is the default: conquest.won", () => {
  setLang("en");
  assert.equal(t("conquest.won"), "THE MAZE IS YOURS");
});

test("setLang('bg') gives today's Bulgarian text", () => {
  setLang("bg");
  try {
    assert.equal(t("conquest.won"), "ЛАБИРИНТЪТ Е ТВОЙ");
  } finally { setLang("en"); }
});

test("args fill {name} places", () => {
  setLang("en");
  assert.equal(t("siege.dots", { n: 3, need: 9 }), "DOTS 3/9");
});

test("a key missing in bg falls back to en", () => {
  const missing = KEYS.find(k => !(k in bg));
  assert.ok(missing, "the test needs a key that bg does not have");
  setLang("bg");
  try {
    assert.equal(t(missing), en[missing]);
  } finally { setLang("en"); }
});

test("an unknown key returns the key itself", () => {
  setLang("en");
  assert.equal(t("no.such.key"), "no.such.key");
});

test("an unknown language falls back to en", () => {
  setLang("xx");
  try {
    assert.equal(t("conquest.won"), "THE MAZE IS YOURS");
  } finally { setLang("en"); }
});

test("KEYS lists every en key, including the required ones", () => {
  assert.deepEqual(KEYS, Object.keys(en));
  for (const k of ["conquest.won", "classic.allDots", "attempt.failed", "classic.exitWon",
    "classic.allCaught", "death.banner", "start.prompt", "siege.dots", "siege.towers",
    "siege.mazeTaken", "siege.underAttack", "siege.attackers", "refused.rules",
    "refused.proto", "refused.cool", "refused.noId"]) assert.ok(KEYS.includes(k), k);
});

// every key the code uses exists in en: t("…") literals anywhere in src/
// (and the net adapter's note("…")/die("…") status keys), every non-empty
// `w.msg = "…"` literal (the core's message keys), and every refusal key the
// relay sends (refuse/refuseC("…") in net-server.js and server/**/*.cjs)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const SRC = new URL("../src/", import.meta.url).pathname;
function jsFiles(dir){
  const out = [];
  for (const n of readdirSync(dir)){
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...jsFiles(p));
    else if (p.endsWith(".js")) out.push(p);
  }
  return out;
}

test("every used key exists in en", () => {
  const used = [];
  for (const f of jsFiles(SRC)){
    const s = readFileSync(f, "utf8");
    for (const m of s.matchAll(/\b(?:t|note|die)\(\s*"([^"]*)"/g)) used.push([f, m[1]]);
    for (const m of s.matchAll(/\bw\.msg\s*=\s*"([^"]*)"/g)) if (m[1] !== "") used.push([f, m[1]]);
  }
  assert.ok(used.length > 20, "the scan found the keys in use (" + used.length + ")");
  // the keys the page's <template>s name for their JS to fill ([data-t])
  const page = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const tplKeys = [...page.matchAll(/\bdata-t="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(tplKeys.length >= 10, "the scan found the page's data-t keys (" + tplKeys.length + ")");
  for (const k of tplKeys) used.push([SRC + "../index.html", k]);
  // the admin page's keys (admin page Task 5): data-t and data-t-placeholder
  const admin = readFileSync(new URL("../admin.html", import.meta.url), "utf8");
  const admKeys = [...admin.matchAll(/\bdata-t(?:-placeholder)?="([^"]*)"/g)].map((m) => m[1]);
  assert.ok(admKeys.length >= 10, "the scan found admin.html's data-t keys (" + admKeys.length + ")");
  for (const k of admKeys) used.push([SRC + "../admin.html", k]);
  // the relay's refusals: net-server.js plus its classes under server/
  const ROOT = new URL("../", import.meta.url).pathname;
  const relayFiles = ["net-server.js", ...readdirSync(ROOT + "server", { recursive: true })
    .filter((n) => n.endsWith(".cjs")).sort().map((n) => "server/" + n)];
  const refusals = [];
  for (const f of relayFiles) {
    const relay = readFileSync(ROOT + f, "utf8");
    for (const m of relay.matchAll(/\brefuseC?\(\s*ws\s*,\s*"([^"]*)"/g)) refusals.push([SRC + "../" + f, m[1]]);
  }
  assert.ok(refusals.length >= 15, "the scan found the relay's refusals (" + refusals.length + ")");
  used.push(...refusals);
  const missing = used.filter(([, k]) => !KEYS.includes(k)).map(([f, k]) => f.slice(SRC.length) + ": " + k);
  assert.deepEqual(missing, []);
});

test("bg has no key that en lacks", () => {
  assert.deepEqual(Object.keys(bg).filter(k => !KEYS.includes(k)), []);
});

test("w.msgArgs travels in serialize/restore, not in tickHash", async () => {
  const Core = await import("./fixtures/core.mjs");
  const w = Core.createWorld({ seed: 7 });
  assert.equal(w.msgArgs, null);
  const h0 = w.tickHash();
  w.msg = "attempt.n"; w.msgArgs = { n: 3 };
  assert.equal(w.tickHash(), h0, "msg/msgArgs are not hashed");
  const w2 = Core.createWorld({ seed: 7 });
  w2.restore(w.serialize());
  assert.equal(w2.msg, "attempt.n");
  assert.deepEqual(w2.msgArgs, { n: 3 });
});

// bombs Task 5: the flame's death markers (deadTo keys the core emits from
// src/plugins/artifacts/fuse.js since artifacts T7, not t() literals) exist
// in both languages
test("by.bomb and by.ownBomb exist in en and bg", () => {
  setLang("en");
  assert.equal(t("by.bomb", { n: 2 }), "P2's bomb");
  assert.equal(t("by.ownBomb"), "your own bomb");
  for (const k of ["by.bomb", "by.ownBomb"]) assert.ok(k in bg, k);
});
