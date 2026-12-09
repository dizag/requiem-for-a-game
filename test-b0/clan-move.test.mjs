// clan-move.test.mjs — a guest who logs in keeps their clan (design-clans.md,
// „Отворено“). The relay sends clanMove {from, to}: the guest's pseudonym
// becomes the account's everywhere in the clans. When both are in a clan the
// account wins (like the home, login spec D2): the guest leaves theirs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyClan } from "../src/clans/logic/apply.js";
import { emptyClans, hello, clanOf } from "../src/clans/logic/state.js";
import CFG from "../src/config/clans.json" with { type: "json" };

let ids = 0;
const ctx = (now = 1000) => ({
  now, cfg: CFG, newId: () => "c-" + (++ids), balance: () => 500,
  pieceOf: (id, type) => ({ type, left: 5, hp: null }), fits: () => true, busy: () => false,
});
const run = (s, by, msg, now) => {
  const r = applyClan(s, by, msg, ctx(now));
  assert.ok(r.ok, "refused: " + r.key);
  return r;
};
const move = (s, from, to, now = 5000) => run(s, "relay", { t: "clanMove", from, to }, now);

// "gst" (the guest) leads RQM with "bob"; "acc" (the account) is known
function band(){
  ids = 0;
  let s = ["gst", "bob", "acc", "cez"].reduce((a, id) => hello(a, id, id.toUpperCase()), emptyClans());
  s = run(s, "gst", { t: "clanCreate", name: "Requiem", tag: "RQM" }).state;
  s = run(s, "gst", { t: "clanInvite", who: "bob" }).state;
  s = run(s, "bob", { t: "clanAccept", clan: "c-1" }).state;
  s = run(s, "gst", { t: "clanDeposit", n: 50 }).state;
  s = run(s, "gst", { t: "clanSay", text: "hi" }).state;
  s = run(s, "gst", { t: "clanStorePut", type: "dash" }).state;
  return s;
}

test("only the relay may move a player", () => {
  const s = band();
  assert.equal(applyClan(s, "bob", { t: "clanMove", from: "gst", to: "acc" }, ctx()).key, "clan.noRight");
});

test("the account takes the guest's place: role, join time, vault, chat, store", () => {
  const before = band();
  const r = move(before, "gst", "acc");
  const c = r.state.clans["c-1"];
  const was = before.clans["c-1"].members.find((m) => m.id === "gst");
  assert.deepEqual(c.members.find((m) => m.id === "acc"), { ...was, id: "acc" });
  assert.equal(c.members.some((m) => m.id === "gst"), false);
  assert.equal(r.state.players.acc.clan, "c-1");
  assert.equal(r.state.players.gst, undefined, "the guest is gone");
  assert.equal(c.vault.points, 50);
  assert.ok(c.vault.ledger.every((l) => l.by !== "gst"));
  assert.ok(r.state.chat["c-1"].every((l) => l.id === "acc"));
  assert.equal(c.store[0].by, "acc");
  assert.ok(!JSON.stringify(r.state).includes("\"gst\""), "no trace of the guest's pseudonym");
  assert.ok(r.touch.includes("acc"));
});

test("the account keeps its own nick; it gets the guest's when it had none", () => {
  const s = band();
  assert.equal(move(s, "gst", "acc").state.players.acc.nick, "ACC");
  assert.equal(move(s, "gst", "new").state.players.new.nick, "GST");
});

test("an unknown guest moves nothing", () => {
  const s = band();
  const r = move(s, "nobody", "acc");
  assert.deepEqual(r.state, s);
});

test("both in a clan: the account wins, the guest leaves theirs (written in the history)", () => {
  let s = band();
  s = run(s, "acc", { t: "clanCreate", name: "Others", tag: "OTH" }).state;
  const r = move(s, "gst", "acc");
  assert.equal(clanOf(r.state, "acc").tag, "OTH");
  const rqm = r.state.clans["c-1"];
  assert.deepEqual(rqm.members.map((m) => [m.id, m.role]), [["bob", "leader"]], "the leader's place passed on");
  assert.equal(rqm.store[0].by, "acc", "what the guest put in stays, under the account");
  assert.deepEqual(r.state.players.acc.history.map((h) => [h.tag, h.how]), [["RQM", "left"]]);
  assert.ok(r.news.some((n) => n.key === "clan.left" && n.clan === "c-1"));
  assert.equal(r.state.players.gst, undefined);
});

test("the guest's open invite and join ask move to the account; a double is dropped", () => {
  let s = band();
  s = run(s, "cez", { t: "clanCreate", name: "Third", tag: "TRD" }).state;   // c-2
  s = run(s, "gst", { t: "clanLeave" }).state;
  s = run(s, "cez", { t: "clanInvite", who: "gst" }).state;
  s = run(s, "cez", { t: "clanInvite", who: "acc" }).state;
  const r = move(s, "gst", "acc");
  assert.deepEqual(r.state.clans["c-2"].invites.map((i) => i.id), ["acc"]);
});

test("the histories join, newest first; the later leave time counts for the cooldown", () => {
  let s = band();
  s = run(s, "gst", { t: "clanLeave" }, 2000).state;
  s = run(s, "acc", { t: "clanCreate", name: "Others", tag: "OTH" }, 3000).state;
  s = run(s, "acc", { t: "clanLeave" }, 4000).state;
  const r = move(s, "gst", "acc");
  assert.deepEqual(r.state.players.acc.history.map((h) => h.tag), ["OTH", "RQM"]);
  assert.equal(r.state.players.acc.leftAt, 4000);
});
