// clan-terms.test.mjs — clans sandbox: what a clan asks of a player who asks
// to join (owner 2026-12-09): an entry fee, a recommendation from a member,
// a number of delivered packages; and each player's clan history (which
// clans they were in, when, and how they left). Each term is off (0 / false)
// until the leader sets it in clanEdit.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyClan } from "../src/clans/logic/apply.js";
import { emptyClans, hello } from "../src/clans/logic/state.js";
import { clanList, clanMe } from "../src/clans/host/clan-view.js";
import CFG from "../src/config/clans.json" with { type: "json" };

let seq = 0;
const wallets = {};
const done = {};
const ctx = (now = 1000) => ({
  now, cfg: CFG, newId: () => "c-" + (++seq),
  balance: (id) => (id in wallets ? wallets[id] : 1000),
  delivered: (id) => done[id] || 0,
  deliveredTo: (id, owners) => owners.reduce((n, o) => n + ((toward[id] || {})[o] || 0), 0),
});
const toward = {};   // id -> {owner: packages delivered to that owner's maze}
const people = (...ids) => ids.reduce((s, id) => hello(s, id, id.toUpperCase()), emptyClans());
const go = (s, by, msg, now) => applyClan(s, by, msg, ctx(now));
const run = (s, by, msg, now) => {
  const r = go(s, by, msg, now);
  assert.ok(r.ok, "refused: " + r.key);
  return r.state;
};

// ana leads RQM, cez is a member; bob and dim have no clan
function clan(terms = {}){
  for (const k of Object.keys(wallets)) delete wallets[k];
  for (const k of Object.keys(done)) delete done[k];
  for (const k of Object.keys(toward)) delete toward[k];
  let s = people("ana", "bob", "cez", "dim");
  s = run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  s = run(s, "ana", { t: "clanInvite", who: "cez" });
  s = run(s, "cez", { t: "clanAccept", clan: s.players.ana.clan });
  if (Object.keys(terms).length) s = run(s, "ana", { t: "clanEdit", ...terms });
  return s;
}

test("terms: a new clan asks nothing; the leader sets fee, recommendation, deliveries", () => {
  let s = clan();
  const c = s.players.ana.clan;
  assert.deepEqual(s.clans[c].terms, { fee: 0, vouch: false, deliveries: 0, trial: 0 });
  s = run(s, "ana", { t: "clanEdit", fee: 200, vouch: true, deliveries: 3, trial: 2 });
  assert.deepEqual(s.clans[c].terms, { fee: 200, vouch: true, deliveries: 3, trial: 2 });
});

test("terms: a fee or deliveries out of range, or a vouch that is not yes/no, is refused", () => {
  const s = clan();
  assert.equal(go(s, "ana", { t: "clanEdit", fee: -1 }).key, "clan.badFee");
  assert.equal(go(s, "ana", { t: "clanEdit", fee: CFG.clan.entryFeeMax + 1 }).key, "clan.badFee");
  assert.equal(go(s, "ana", { t: "clanEdit", deliveries: 1.5 }).key, "clan.badDeliveries");
  assert.equal(go(s, "ana", { t: "clanEdit", deliveries: CFG.clan.deliveriesMax + 1 }).key, "clan.badDeliveries");
  assert.equal(go(s, "ana", { t: "clanEdit", trial: -1 }).key, "clan.badTrial");
  assert.equal(go(s, "ana", { t: "clanEdit", trial: CFG.clan.trialMax + 1 }).key, "clan.badTrial");
  assert.equal(go(s, "ana", { t: "clanEdit", vouch: "yes" }).key, "clan.badVouch");
});

test("fee: paid on approval from the player's wallet into the vault", () => {
  let s = clan({ fee: 200 });
  const c = s.players.ana.clan;
  s = run(s, "bob", { t: "clanApply", clan: c });
  const r = go(s, "ana", { t: "clanApplyOk", who: "bob" });
  assert.ok(r.ok);
  assert.equal(r.state.players.bob.clan, c);
  assert.equal(r.state.clans[c].vault.points, 200);
  assert.deepEqual(r.wallet, [{ who: "bob", delta: -200, why: "clanEntry" }]);
  assert.equal(r.state.clans[c].vault.ledger[0].why, "entry");
});

test("fee: too poor to ask is refused; too poor at approval keeps the ask", () => {
  let s = clan({ fee: 200 });
  const c = s.players.ana.clan;
  wallets.bob = 100;
  assert.equal(go(s, "bob", { t: "clanApply", clan: c }).key, "clan.poorFee");
  wallets.bob = 300;
  s = run(s, "bob", { t: "clanApply", clan: c });
  wallets.bob = 50;
  assert.equal(go(s, "ana", { t: "clanApplyOk", who: "bob" }).key, "clan.theyPoor");
  assert.equal(s.clans[c].applies.length, 1);
});

test("fee: an invite is free", () => {
  let s = clan({ fee: 200 });
  const c = s.players.ana.clan;
  s = run(s, "ana", { t: "clanInvite", who: "bob" });
  const r = go(s, "bob", { t: "clanAccept", clan: c });
  assert.ok(r.ok);
  assert.deepEqual(r.wallet, []);
  assert.equal(r.state.clans[c].vault.points, 0);
});

test("deliveries: too few to ask is refused with how many more are needed", () => {
  let s = clan({ deliveries: 3 });
  const c = s.players.ana.clan;
  done.bob = 1;
  const r = go(s, "bob", { t: "clanApply", clan: c });
  assert.equal(r.key, "clan.fewDeliveries");
  assert.deepEqual(r.args, { n: 2 });
  done.bob = 3;
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.equal(s.clans[c].applies.length, 1);
});

test("vouch: approval waits for a recommendation from a member", () => {
  let s = clan({ vouch: true });
  const c = s.players.ana.clan;
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.equal(go(s, "ana", { t: "clanApplyOk", who: "bob" }).key, "clan.needVouch");
  s = run(s, "cez", { t: "clanVouch", who: "bob" });
  assert.deepEqual(s.clans[c].applies[0].vouches, ["cez"]);
  assert.equal(go(s, "cez", { t: "clanVouch", who: "bob" }).key, "clan.vouched");
  s = run(s, "ana", { t: "clanApplyOk", who: "bob" });
  assert.equal(s.players.bob.clan, c);
});

test("vouch: off in the clan, or for no such ask, is refused; a clanless player may not vouch", () => {
  let s = clan();
  const c = s.players.ana.clan;
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.equal(go(s, "cez", { t: "clanVouch", who: "bob" }).key, "clan.noVouch");
  s = run(s, "ana", { t: "clanEdit", vouch: true });
  assert.equal(go(s, "cez", { t: "clanVouch", who: "dim" }).key, "clan.noApply");
  assert.equal(go(s, "dim", { t: "clanVouch", who: "bob" }).key, "clan.noClan");
});

test("history: leaving, being removed and a disband are written, newest first", () => {
  let s = clan();
  const c = s.players.ana.clan;
  s = run(s, "cez", { t: "clanLeave" }, 2000);
  s = run(s, "ana", { t: "clanInvite", who: "bob" }, 2100);
  s = run(s, "bob", { t: "clanAccept", clan: c }, 2200);
  s = run(s, "ana", { t: "clanKick", who: "bob" }, 3000);
  s = run(s, "ana", { t: "clanDisband" }, 4000);
  const h = (id) => s.players[id].history.map((x) => [x.tag, x.how, x.from, x.to]);
  assert.deepEqual(h("cez"), [["RQM", "left", 1000, 2000]]);
  assert.deepEqual(h("bob"), [["RQM", "kicked", 2200, 3000]]);
  assert.deepEqual(h("ana"), [["RQM", "disbanded", 1000, 4000]]);
  assert.equal(s.players.ana.history[0].name, "Requiem");
});

test("history: only the last historyKeep are kept", () => {
  let s = clan();
  for (let i = 0; i < CFG.clan.historyKeep + 2; i++){
    const now = 10_000_000 * (i + 1);
    s = run(s, "bob", { t: "clanCreate", name: "Tmp clan", tag: "T" + i }, now);
    s = run(s, "bob", { t: "clanLeave" }, now + 1);
  }
  assert.equal(s.players.bob.history.length, CFG.clan.historyKeep);
  assert.equal(s.players.bob.history[0].tag, "T" + (CFG.clan.historyKeep + 1));
});

test("clanMe: a player sees their own history; the leader sees each asker's history and deliveries", () => {
  let s = clan({ vouch: true });
  const c = s.players.ana.clan;
  s = run(s, "dim", { t: "clanCreate", name: "Dusk", tag: "DSK" }, 1500);
  s = run(s, "dim", { t: "clanLeave" }, 2000);
  s = run(s, "dim", { t: "clanApply", clan: c }, 2000 + CFG.clan.rejoinCoolMs);
  done.dim = 4;
  const lead = clanMe(s, "ana", 2001 + CFG.clan.rejoinCoolMs, (id) => done[id] || 0);
  assert.equal(lead.askers.dim.delivered, 4);
  assert.deepEqual(lead.askers.dim.history.map((x) => x.tag), ["DSK"]);
  const me = clanMe(s, "dim", 2001 + CFG.clan.rejoinCoolMs, (id) => done[id] || 0);
  assert.deepEqual(me.history.map((x) => x.tag), ["DSK"]);
});

test("clanList: shows each clan's terms and how many deliveries the player has", () => {
  const s = clan({ fee: 200, vouch: true, deliveries: 3 });
  done.bob = 1;
  const l = clanList(s, "bob", CFG, 1);
  assert.deepEqual(l.clans[0].terms, { fee: 200, vouch: true, deliveries: 3, trial: 0 });
  assert.equal(l.delivered, 1);
});

test("trial: only packages delivered to a member's maze count; the ask waits until there are enough", () => {
  let s = clan({ trial: 3 });
  const c = s.players.ana.clan;
  done.bob = 9;                                  // delivered elsewhere: not the trial
  toward.bob = { dim: 5, ana: 1, cez: 1 };       // dim is in no clan
  const r = go(s, "bob", { t: "clanApply", clan: c });
  assert.equal(r.key, "clan.fewTrial");
  assert.deepEqual(r.args, { n: 1 });
  toward.bob.cez = 2;
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.equal(s.clans[c].applies.length, 1);
});

test("trial: a maze of a player who left the clan no longer counts", () => {
  let s = clan({ trial: 2 });
  const c = s.players.ana.clan;
  toward.bob = { cez: 2 };
  s = run(s, "cez", { t: "clanLeave" });
  assert.equal(go(s, "bob", { t: "clanApply", clan: c }).key, "clan.fewTrial");
});

test("trial: clanList tells each clan how many trial packages the player has; the leader sees the asker's", () => {
  let s = clan({ trial: 2 });
  const c = s.players.ana.clan;
  toward.bob = { ana: 1, cez: 1 };
  const to = ctx().deliveredTo;
  const l = clanList(s, "bob", CFG, 0, to);
  assert.equal(l.clans.find((x) => x.id === c).trial, 2);
  s = run(s, "bob", { t: "clanApply", clan: c });
  assert.equal(clanMe(s, "ana", 1001, () => 0, to).askers.bob.trial, 2);
  assert.equal(clanList(s, "bob", CFG, 0).clans[0].trial, 0, "no stats: 0");
});
