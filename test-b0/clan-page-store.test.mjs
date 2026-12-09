// clan-page-store.test.mjs — the clans page and the clan's store: what the
// model shows (the store, the item asks, the player's backpack, which
// buttons each row keeps) and the sandbox's made-up backpacks (fake-kits).
import { test } from "node:test";
import assert from "node:assert/strict";
import { newPlayer, receive, screen } from "../src/clans/page/model.js";
import { createFakeKits } from "../src/clans/sandbox/fake-kits.js";
import CFG from "../src/config/clans.json" with { type: "json" };

const clan = (role) => ({
  id: "c-1", name: "Requiem", tag: "RQM", frame: "#fff", notice: "", terms: {},
  members: [{ id: "ana", role: "leader" }, { id: "cez", role }].filter((m, i) => i === 1 || role !== "leader"),
  invites: [], asks: [], applies: [], vault: { points: 0, ledger: [] },
  store: [{ item: "i1", type: "shield", left: 5, hp: 2, by: "ana" }, { item: "i2", type: "bombs", left: null, hp: null, by: "cez" }],
  itemAsks: [{ ask: "a1", by: "cez", item: "i1", type: "shield", until: 9e15 }],
});
function seen(role, asks = true){
  const p = newPlayer();
  const c = clan(role);
  if (!asks) c.itemAsks = [];
  receive(p, { t: "clanMe", clan: c, invites: [], nicks: { ana: "ANA", cez: "CEZ" }, history: [], askers: {},
               kit: [{ type: "dash", count: 2 }] }, CFG);
  return screen(p, "cez", CFG, 0);
}

test("screen: the backpack, the store with its rows and the item asks", () => {
  const s = seen("member");
  assert.deepEqual(s.kit, [{ type: "dash", count: 2 }]);
  assert.equal(s.clan.storeMax, CFG.clan.storeMax);
  assert.deepEqual(s.clan.store.map((x) => [x.id, x.type, x.by]), [["i1", "shield", "ANA"], ["i2", "bombs", "CEZ"]]);
  assert.deepEqual(s.clan.itemAsks, [{ id: "a1", who: "CEZ", type: "shield" }]);
});

test("screen: a member asks while under asksMax open asks, an officer takes", () => {
  const m = seen("member");
  assert.deepEqual(m.clan.store.map((x) => x.can), [{ storeTake: false, storeAsk: false }, { storeTake: false, storeAsk: false }]);
  const free = seen("member", false);
  assert.deepEqual(free.clan.store.map((x) => x.can), [{ storeTake: false, storeAsk: true }, { storeTake: false, storeAsk: true }]);
  const o = seen("officer");
  assert.deepEqual(o.clan.store.map((x) => x.can), [{ storeTake: true, storeAsk: false }, { storeTake: true, storeAsk: false }]);
});

test("screen: no clanMe yet, no backpack", () => {
  assert.deepEqual(screen(newPlayer(), "cez", CFG, 0).kit, []);
});

function mem(){
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}

test("fake-kits: start backpack, give, take, reset", () => {
  const kits = createFakeKits(mem(), "k", [{ type: "bombs", count: 2 }]);
  assert.deepEqual(kits.held("ana"), [{ type: "bombs", count: 2 }]);
  assert.deepEqual(kits.pieceOf("ana", "bombs"), { type: "bombs", left: null, hp: null });
  assert.equal(kits.pieceOf("ana", "shield"), null);
  assert.equal(kits.busy("ana"), false);
  assert.equal(kits.fits("ana", "shield"), true);
  kits.give("ana", "bombs");
  kits.give("ana", "bombs");
  assert.deepEqual(kits.held("ana"), []);
  kits.take("bob", { type: "shield", left: 3, hp: 1 });
  assert.deepEqual(kits.held("bob"), [{ type: "bombs", count: 2 }, { type: "shield", count: 1 }]);
  kits.reset();
  assert.deepEqual(kits.held("ana"), [{ type: "bombs", count: 2 }]);
});
