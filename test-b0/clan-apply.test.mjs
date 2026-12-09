// clan-apply.test.mjs — clans sandbox: the clan list and asking to join
// (owner 2026-12-09: „лист с клановете за лесен избор“). A player with no
// clan picks one from the list and asks to join; a leader or officer lets
// them in or refuses. The list itself is a read: clanFind -> clanList.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyClan } from "../src/clans/logic/apply.js";
import { emptyClans, hello } from "../src/clans/logic/state.js";
import { clanList } from "../src/clans/host/clan-view.js";
import { createClanDesk } from "../src/clans/host/clan-desk.js";
import { memoryClanStore } from "../src/clans/store/memory-store.js";
import CFG from "../src/config/clans.json" with { type: "json" };

let seq = 0;
const ctx = (now = 1000) => ({ now, cfg: CFG, newId: () => "c-" + (++seq) });
const people = (...ids) => ids.reduce((s, id) => hello(s, id, id.toUpperCase()), emptyClans());
const run = (s, by, msg, now) => {
  const r = applyClan(s, by, msg, ctx(now));
  assert.ok(r.ok, "refused: " + r.key);
  return r.state;
};
const no = (s, by, msg, now) => applyClan(s, by, msg, ctx(now));

function two(){
  let s = people("ana", "bob", "cez", "dim");
  s = run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  s = run(s, "dim", { t: "clanCreate", name: "Dusk", tag: "DSK" });
  return s;
}

test("apply: a player with no clan asks; the clan holds the ask", () => {
  let s = two();
  const c = s.players.ana.clan;
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.deepEqual(s.clans[c].applies.map((a) => a.id), ["bob"]);
  assert.equal(s.players.bob.clan, null);
});

test("apply: twice to the same clan, to no clan, or from inside a clan is refused", () => {
  let s = two();
  const c = s.players.ana.clan;
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.equal(no(s, "bob", { t: "clanApply", clan: c }).key, "clan.applied");
  assert.equal(no(s, "bob", { t: "clanApply", clan: "c-none" }).key, "clan.noSuchClan");
  assert.equal(no(s, "dim", { t: "clanApply", clan: c }).key, "clan.inClan");
});

test("applyOk: an officer lets them in; every other ask and invite of theirs goes", () => {
  let s = two();
  const c = s.players.ana.clan, d = s.players.dim.clan;
  s = run(s, "ana", { t: "clanInvite", who: "cez" });
  s = run(s, "cez", { t: "clanAccept", clan: c });
  s = run(s, "ana", { t: "clanRole", who: "cez", role: "officer" });
  s = run(s, "bob", { t: "clanApply", clan: c });
  s = run(s, "bob", { t: "clanApply", clan: d });
  s = run(s, "cez", { t: "clanApplyOk", who: "bob" });
  assert.equal(s.players.bob.clan, c);
  assert.equal(s.clans[c].members.at(-1).role, "member");
  assert.deepEqual(s.clans[c].applies, []);
  assert.deepEqual(s.clans[d].applies, []);
});

test("applyOk / applyNo: a member may not; refused, the ask goes; an old one expires", () => {
  let s = two();
  const c = s.players.ana.clan;
  s = run(s, "ana", { t: "clanInvite", who: "cez" });
  s = run(s, "cez", { t: "clanAccept", clan: c });
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.equal(no(s, "cez", { t: "clanApplyOk", who: "bob" }).key, "clan.noRight");
  const refused = run(s, "ana", { t: "clanApplyNo", who: "bob" });
  assert.deepEqual(refused.clans[c].applies, []);
  assert.equal(no(s, "ana", { t: "clanApplyOk", who: "bob" }, 1000 + CFG.clan.applyTtlMs + 1).key, "clan.noApply");
});

test("applyOk: a full clan, or a player who just left a clan, waits", () => {
  let s = people("ana", "bob", "cez");
  s = run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  const c = s.players.ana.clan;
  s = run(s, "ana", { t: "clanInvite", who: "bob" });
  s = run(s, "bob", { t: "clanAccept", clan: c });
  s = run(s, "bob", { t: "clanLeave" }, 2000);
  s = run(s, "bob", { t: "clanApply", clan: c }, 3000);
  assert.equal(no(s, "ana", { t: "clanApplyOk", who: "bob" }, 4000).key, "clan.cool");
});

test("clanList: every clan with tag, name, frame, size and notice, biggest first", () => {
  let s = two();
  s = run(s, "ana", { t: "clanInvite", who: "bob" });
  s = run(s, "bob", { t: "clanAccept", clan: s.players.ana.clan });
  const l = clanList(s, "cez", CFG);
  assert.equal(l.t, "clanList");
  assert.deepEqual(l.clans.map((c) => [c.tag, c.members, c.max]), [["RQM", 2, CFG.clan.maxMembers], ["DSK", 1, CFG.clan.maxMembers]]);
  assert.equal(l.clans[0].applied, false);
  assert.ok("frame" in l.clans[0] && "name" in l.clans[0] && "notice" in l.clans[0]);
});

test("desk: clanFind answers clanList; an ask reaches the leader in clanMe", async () => {
  const sent = [];
  let n = 0;
  const desk = createClanDesk({
    store: memoryClanStore(), cfg: CFG, now: () => 1000, newId: () => "c-" + (++n),
    wallet: { balance: () => 0, move: () => {} }, send: (to, msg) => sent.push({ to, msg }),
  });
  const last = (to, t) => sent.filter((x) => x.to === to && x.msg.t === t).at(-1)?.msg;
  await desk.hello("ana", "ANA");
  await desk.hello("bob", "BOB");
  await desk.handle("ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  await desk.handle("bob", { t: "clanFind" });
  const list = last("bob", "clanList");
  assert.equal(list.clans[0].tag, "RQM");
  await desk.handle("bob", { t: "clanApply", clan: list.clans[0].id });
  assert.deepEqual(last("ana", "clanMe").clan.applies.map((a) => a.id), ["bob"]);
  assert.equal(last("ana", "clanMe").nicks.bob, "BOB");
  assert.equal(last("bob", "clanList").clans[0].applied, true);
});
