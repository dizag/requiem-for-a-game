// clan-chat.test.mjs — clans sandbox: the clan chat. Only members write, a
// line is trimmed and capped, one line per minGapMs, the last `keep` stay.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyClan } from "../src/clans/logic/apply.js";
import { emptyClans, hello } from "../src/clans/logic/state.js";
import CFG from "../src/config/clans.json" with { type: "json" };

const ctx = (now) => ({ now, cfg: CFG, newId: () => "c-1" });
const run = (s, by, msg, now = 1000) => {
  const r = applyClan(s, by, msg, ctx(now));
  assert.ok(r.ok, "refused: " + r.key);
  return r;
};
const no = (s, by, msg, now = 1000) => applyClan(s, by, msg, ctx(now)).key;
const founded = () => run(hello(hello(emptyClans(), "ana", "ANA"), "bob", "BOB"), "ana",
  { t: "clanCreate", name: "Requiem", tag: "RQM" }).state;

test("say: a member's line goes to the clan chat and out as news", () => {
  const r = run(founded(), "ana", { t: "clanSay", text: "  hello  " });
  assert.deepEqual(r.state.chat["c-1"], [{ clan: "c-1", id: "ana", at: 1000, text: "hello" }]);
  assert.deepEqual(r.chat, [{ clan: "c-1", line: { clan: "c-1", id: "ana", at: 1000, text: "hello" } }]);
});

test("say: no clan, empty, too fast — refused", () => {
  const s = founded();
  assert.equal(no(s, "bob", { t: "clanSay", text: "hi" }), "clan.noClan");
  assert.equal(no(s, "ana", { t: "clanSay", text: "   " }), "chat.empty");
  const s2 = run(s, "ana", { t: "clanSay", text: "one" }, 1000).state;
  assert.equal(no(s2, "ana", { t: "clanSay", text: "two" }, 1000 + CFG.chat.minGapMs - 1), "chat.tooFast");
  run(s2, "ana", { t: "clanSay", text: "two" }, 1000 + CFG.chat.minGapMs);
});

test("say: a long line is cut to lineMax, the chat keeps the last `keep` lines", () => {
  let s = run(founded(), "ana", { t: "clanSay", text: "x".repeat(CFG.chat.lineMax + 50) }).state;
  assert.equal(s.chat["c-1"][0].text.length, CFG.chat.lineMax);
  for (let i = 1; i <= CFG.chat.keep + 3; i++)
    s = run(s, "ana", { t: "clanSay", text: "n" + i }, 1000 + i * CFG.chat.minGapMs).state;
  assert.equal(s.chat["c-1"].length, CFG.chat.keep);
  assert.equal(s.chat["c-1"].at(-1).text, "n" + (CFG.chat.keep + 3));
});

test("disband drops the chat", () => {
  let s = run(founded(), "ana", { t: "clanSay", text: "bye" }).state;
  s = run(s, "ana", { t: "clanDisband" }).state;
  assert.equal(s.chat["c-1"], undefined);
});
