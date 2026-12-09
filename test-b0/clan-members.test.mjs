// clan-members.test.mjs — clans sandbox (docs/wiki/design-clans.md): the pure
// rules for founding a clan, invites, leaving, kicking, roles and the
// leader's succession. No DOM, no relay, no store.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyClan } from "../src/clans/logic/apply.js";
import { emptyClans, hello } from "../src/clans/logic/state.js";
import CFG from "../src/config/clans.json" with { type: "json" };

const H = 3600000;
let seq = 0;
const ctx = (now = 1000) => ({ now, cfg: CFG, newId: () => "c-" + (++seq) });
const people = (...ids) => ids.reduce((s, id) => hello(s, id, id.toUpperCase()), emptyClans());
const run = (s, by, msg, now) => {
  const r = applyClan(s, by, msg, ctx(now));
  assert.ok(r.ok, "refused: " + r.key);
  return r.state;
};
const no = (s, by, msg, now) => applyClan(s, by, msg, ctx(now));
const clanOf = (s, id) => s.clans[s.players[id].clan];
const roleOf = (s, id) => clanOf(s, id).members.find((m) => m.id === id).role;

function band(n = 2){
  const ids = ["ana", "bob", "cez", "dim", "eva", "fil", "gal", "hri", "iva"].slice(0, n);
  let s = people(...ids);
  s = run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  for (const id of ids.slice(1)){
    s = run(s, "ana", { t: "clanInvite", who: id });
    s = run(s, id, { t: "clanAccept", clan: s.players.ana.clan });
  }
  return s;
}

test("create: the founder leads, gets a free frame colour, the tag is upper case", () => {
  const s = run(people("ana"), "ana", { t: "clanCreate", name: "Requiem", tag: "rqm" });
  const c = clanOf(s, "ana");
  assert.equal(c.tag, "RQM");
  assert.equal(roleOf(s, "ana"), "leader");
  assert.equal(c.frame, CFG.clan.frames[0]);
  assert.equal(c.vault.points, 0);
});

test("create: a taken tag, a bad name or being in a clan is refused with a key", () => {
  let s = run(people("ana", "bob"), "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  assert.equal(no(s, "bob", { t: "clanCreate", name: "Other", tag: "rqm" }).key, "clan.tagTaken");
  assert.equal(no(s, "bob", { t: "clanCreate", name: "ab", tag: "XY" }).key, "clan.badName");
  assert.equal(no(s, "bob", { t: "clanCreate", name: "Other", tag: "X!" }).key, "clan.badTag");
  assert.equal(no(s, "ana", { t: "clanCreate", name: "Again", tag: "AGN" }).key, "clan.inClan");
  s = run(s, "bob", { t: "clanCreate", name: "Other", tag: "OTH" });
  assert.equal(clanOf(s, "bob").frame, CFG.clan.frames[1], "the next free frame");
});

test("invite + accept: the guest joins as a member, every invite to them goes", () => {
  let s = people("ana", "bob", "cez");
  s = run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  s = run(s, "cez", { t: "clanCreate", name: "Other", tag: "OTH" });
  s = run(s, "ana", { t: "clanInvite", who: "bob" });
  s = run(s, "cez", { t: "clanInvite", who: "bob" });
  s = run(s, "bob", { t: "clanAccept", clan: s.players.ana.clan });
  assert.equal(roleOf(s, "bob"), "member");
  assert.equal(clanOf(s, "cez").invites.length, 0);
});

test("invite: a member may not invite; an invite expires", () => {
  let s = band(2);
  s = hello(s, "cez", "CEZ");
  assert.equal(no(s, "bob", { t: "clanInvite", who: "cez" }).key, "clan.noRight");
  s = run(s, "ana", { t: "clanInvite", who: "cez" }, 1000);
  const late = 1000 + CFG.clan.inviteTtlMs + 1;
  assert.equal(no(s, "cez", { t: "clanAccept", clan: s.players.ana.clan }, late).key, "clan.noInvite");
});

test("full: the ninth player cannot join", () => {
  let s = band(8);
  s = hello(s, "iva", "IVA");
  assert.equal(no(s, "ana", { t: "clanInvite", who: "iva" }).key, "clan.full");
});

test("leave: the leader's place goes to the oldest officer, else the oldest member", () => {
  let s = band(3);
  s = run(s, "ana", { t: "clanRole", who: "cez", role: "officer" });
  s = run(s, "ana", { t: "clanLeave" });
  assert.equal(s.players.ana.clan, null);
  assert.equal(roleOf(s, "cez"), "leader");
  s = run(s, "cez", { t: "clanLeave" });
  assert.equal(roleOf(s, "bob"), "leader");
});

test("leave: the last one out disbands the clan", () => {
  let s = run(people("ana"), "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  const id = s.players.ana.clan;
  s = run(s, "ana", { t: "clanLeave" });
  assert.equal(s.clans[id], undefined);
});

test("rejoin cool: who left waits before joining again", () => {
  let s = band(2);
  s = run(s, "bob", { t: "clanLeave" }, 2000);
  s = run(s, "ana", { t: "clanInvite", who: "bob" }, 2000);
  assert.equal(no(s, "bob", { t: "clanAccept", clan: s.players.ana.clan }, 3000).key, "clan.cool");
  s = run(s, "ana", { t: "clanInvite", who: "bob" }, 2000 + H);
  run(s, "bob", { t: "clanAccept", clan: s.players.ana.clan }, 2000 + CFG.clan.rejoinCoolMs);
});

test("kick: an officer kicks a member but not another officer", () => {
  let s = band(3);
  s = run(s, "ana", { t: "clanRole", who: "bob", role: "officer" });
  assert.equal(no(s, "cez", { t: "clanKick", who: "bob" }).key, "clan.noRight");
  s = run(s, "ana", { t: "clanRole", who: "cez", role: "officer" });
  assert.equal(no(s, "bob", { t: "clanKick", who: "cez" }).key, "clan.noRight");
  s = run(s, "ana", { t: "clanRole", who: "cez", role: "member" });
  s = run(s, "bob", { t: "clanKick", who: "cez" });
  assert.equal(s.players.cez.clan, null);
});

test("lead: the leader hands over and becomes an officer", () => {
  let s = run(band(2), "ana", { t: "clanLead", who: "bob" });
  assert.equal(roleOf(s, "bob"), "leader");
  assert.equal(roleOf(s, "ana"), "officer");
});

test("edit + disband: only the leader; a frame must be free and from the palette", () => {
  let s = band(2);
  assert.equal(no(s, "bob", { t: "clanEdit", notice: "hi" }).key, "clan.noRight");
  assert.equal(no(s, "ana", { t: "clanEdit", frame: "#123456" }).key, "clan.badFrame");
  s = run(s, "ana", { t: "clanEdit", notice: "Meet at dusk", frame: CFG.clan.frames[2] });
  assert.equal(clanOf(s, "ana").notice, "Meet at dusk");
  const id = s.players.ana.clan;
  s = run(s, "ana", { t: "clanDisband" });
  assert.equal(s.clans[id], undefined);
  assert.equal(s.players.bob.clan, null);
});

test("the rules do not change the state they were given", () => {
  const s = people("ana");
  const before = JSON.stringify(s);
  run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  assert.equal(JSON.stringify(s), before);
});

test("an unknown message is refused", () => {
  assert.equal(no(people("ana"), "ana", { t: "clanNope" }).key, "clan.unknown");
});
