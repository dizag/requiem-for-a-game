// clan-desk.test.mjs — clans sandbox: the desk, the host side that keeps the
// state, asks the store to save it, moves wallets and sends each player the
// messages of design-clans.md (clanMe, clanEvent, clanChat, clanLog, clanNo).
// Here the store and the wallets are in memory and the sends are recorded.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createClanDesk } from "../src/clans/host/clan-desk.js";
import { memoryClanStore } from "../src/clans/store/memory-store.js";
import CFG from "../src/config/clans.json" with { type: "json" };

function setup(){
  const sent = [];
  const wallets = { ana: 500, bob: 500 };
  let n = 0;
  const desk = createClanDesk({
    store: memoryClanStore(), cfg: CFG, now: () => 1000, newId: () => "c-" + (++n),
    wallet: { balance: (id) => wallets[id] || 0, move: (id, d) => { wallets[id] = (wallets[id] || 0) + d; } },
    send: (to, msg) => sent.push({ to, msg }),
  });
  return { desk, sent, wallets, last: (to, t) => sent.filter((s) => s.to === to && s.msg.t === t).at(-1)?.msg };
}

test("hello: the player gets clanMe with no clan and no invites, and an empty log", async () => {
  const { desk, last } = setup();
  await desk.hello("ana", "ANA");
  assert.deepEqual(last("ana", "clanMe"), { t: "clanMe", clan: null, invites: [], nicks: {}, history: [], askers: {}, kit: [] });
  assert.deepEqual(last("ana", "clanLog"), { t: "clanLog", lines: [] });
});

test("a refusal goes only to the sender as clanNo with its key", async () => {
  const { desk, sent, last } = setup();
  await desk.hello("ana", "ANA");
  await desk.handle("ana", { t: "clanSay", text: "hi" });
  assert.deepEqual(last("ana", "clanNo"), { t: "clanNo", key: "clan.noClan", args: {} });
  assert.equal(sent.filter((s) => s.to !== "ana").length, 0);
});

test("invite: the guest sees the invite in clanMe, the clan sees the news", async () => {
  const { desk, last } = setup();
  await desk.hello("ana", "ANA");
  await desk.hello("bob", "BOB");
  await desk.handle("ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  await desk.handle("ana", { t: "clanInvite", who: "bob" });
  assert.equal(last("bob", "clanMe").invites[0].tag, "RQM");
  assert.equal(last("ana", "clanEvent").key, "clan.invited");
  await desk.handle("bob", { t: "clanAccept", clan: "c-1" });
  assert.equal(last("bob", "clanMe").clan.tag, "RQM");
  assert.equal(last("ana", "clanMe").clan.members.length, 2);
  assert.equal(last("bob", "clanMe").nicks.ana, "ANA");
});

test("deposit moves the wallet; chat lines reach every member", async () => {
  const { desk, wallets, last } = setup();
  await desk.hello("ana", "ANA");
  await desk.hello("bob", "BOB");
  await desk.handle("ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  await desk.handle("ana", { t: "clanInvite", who: "bob" });
  await desk.handle("bob", { t: "clanAccept", clan: "c-1" });
  await desk.handle("bob", { t: "clanDeposit", n: 50 });
  assert.equal(wallets.bob, 450);
  assert.equal(last("ana", "clanMe").clan.vault.points, 50);
  await desk.handle("ana", { t: "clanSay", text: "thanks" });
  assert.equal(last("bob", "clanChat").line.text, "thanks");
});

test("the state survives a new desk on the same store", async () => {
  const store = memoryClanStore();
  const mk = () => createClanDesk({ store, cfg: CFG, now: () => 1000, newId: () => "c-1",
    wallet: { balance: () => 500, move: () => {} }, send: () => {} });
  const a = mk();
  await a.hello("ana", "ANA");
  await a.handle("ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  const sent = [];
  const b = createClanDesk({ store, cfg: CFG, now: () => 1000, newId: () => "c-2",
    wallet: { balance: () => 500, move: () => {} }, send: (to, msg) => sent.push(msg) });
  await b.hello("ana", "ANA");
  assert.equal(sent.find((m) => m.t === "clanMe").clan.tag, "RQM");
});

test("store: the desk makes the backpack moves and shows the backpack", async () => {
  const sent = [], packs = { ana: ["shield"], bob: [] };
  const kits = {
    pieceOf: (id, type) => (packs[id].includes(type) ? { type, left: 3, hp: null } : null),
    fits: () => true, busy: () => false,
    held: (id) => packs[id].map((type) => ({ type, count: 1 })),
    give: (id, type) => { packs[id].splice(packs[id].indexOf(type), 1); },
    take: (id, piece) => { packs[id].push(piece.type); },
  };
  let n = 0;
  const desk = createClanDesk({
    store: memoryClanStore(), cfg: CFG, now: () => 1000, newId: () => "c-" + (++n),
    wallet: { balance: () => 0, move: () => {} }, send: (to, msg) => sent.push({ to, msg }), kits,
  });
  const last = (to, t) => sent.filter((s) => s.to === to && s.msg.t === t).at(-1)?.msg;
  await desk.hello("ana", "ANA");
  assert.deepEqual(last("ana", "clanMe").kit, [{ type: "shield", count: 1 }]);
  await desk.handle("ana", { t: "clanCreate", name: "Requiem", tag: "RQM" });
  await desk.handle("ana", { t: "clanStorePut", type: "shield" });
  assert.deepEqual(packs.ana, []);
  const me = last("ana", "clanMe");
  assert.deepEqual(me.kit, []);
  assert.equal(me.clan.store[0].type, "shield");
  await desk.handle("ana", { t: "clanStoreTake", item: me.clan.store[0].item });
  assert.deepEqual(packs.ana, ["shield"]);
  assert.deepEqual(last("ana", "clanMe").clan.store, []);
});
