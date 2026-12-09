// clan-store.test.mjs — the clan's store of artifacts (design-clans.md,
// owner decision 7). A member puts one artifact from their backpack in; the
// leader and officers take one out, a plain member asks and a leader or
// officer approves — the vault's rule. The rules hold no backpacks: ctx
// reads them (pieceOf, fits, busy) and out.kit carries the moves for the host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyClan } from "../src/clans/logic/apply.js";
import { emptyClans, hello } from "../src/clans/logic/state.js";
import { clanMe } from "../src/clans/host/clan-view.js";
import CFG from "../src/config/clans.json" with { type: "json" };

// kits: id -> [type...]; full: ids whose backpack has no room; seated: ids in a maze
function ctx(now = 1000, { kits = {}, full = [], seated = [] } = {}){
  return {
    now, cfg: CFG, newId: () => "c-1", balance: () => 500,
    pieceOf: (id, type) => ((kits[id] || []).includes(type) ? { type, left: 7, hp: null } : null),
    fits: (id) => !full.includes(id),
    busy: (id) => seated.includes(id),
  };
}
const run = (s, by, msg, o, now) => {
  const r = applyClan(s, by, msg, ctx(now, o));
  assert.ok(r.ok, "refused: " + r.key);
  return r;
};
const no = (s, by, msg, o, now) => applyClan(s, by, msg, ctx(now, o)).key;
const store = (s) => s.clans["c-1"].store;
const KITS = { kits: { ana: ["shield"], bob: ["speed"], cez: ["bombs", "dash"] } };

function band(){
  let s = ["ana", "bob", "cez"].reduce((a, id) => hello(a, id, id), emptyClans());
  s = run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" }).state;
  for (const id of ["bob", "cez"]){
    s = run(s, "ana", { t: "clanInvite", who: id }).state;
    s = run(s, id, { t: "clanAccept", clan: "c-1" }).state;
  }
  return run(s, "ana", { t: "clanRole", who: "bob", role: "officer" }).state;
}

test("a new clan has an empty store", () => {
  assert.deepEqual(store(band()), []);
});

test("put: one piece leaves the backpack and enters the store", () => {
  const r = run(band(), "cez", { t: "clanStorePut", type: "bombs" }, KITS);
  assert.equal(store(r.state).length, 1);
  const it = store(r.state)[0];
  assert.deepEqual({ type: it.type, left: it.left, hp: it.hp, by: it.by }, { type: "bombs", left: 7, hp: null, by: "cez" });
  assert.deepEqual(r.kit, [{ who: "cez", give: "bombs" }]);
  assert.equal(r.news[0].key, "clan.stored");
});

test("put: only what the backpack holds, never from inside a maze, never past the cap", () => {
  assert.equal(no(band(), "cez", { t: "clanStorePut", type: "shield" }, KITS), "clan.storeNone");
  assert.equal(no(band(), "cez", { t: "clanStorePut", type: 5 }, KITS), "clan.storeNone");
  assert.equal(no(band(), "cez", { t: "clanStorePut", type: "bombs" }, { ...KITS, seated: ["cez"] }), "clan.storeBusy");
  let s = band();
  for (let i = 0; i < CFG.clan.storeMax; i++) s = run(s, "cez", { t: "clanStorePut", type: "bombs" }, KITS, 1000 + i).state;
  assert.equal(no(s, "cez", { t: "clanStorePut", type: "bombs" }, KITS), "clan.storeFull");
});

test("take: leader and officer take directly, a plain member may not", () => {
  const s = run(band(), "cez", { t: "clanStorePut", type: "dash" }, KITS).state;
  const item = store(s)[0].item;
  assert.equal(no(s, "cez", { t: "clanStoreTake", item }, KITS), "clan.noRight");
  assert.equal(no(s, "bob", { t: "clanStoreTake", item: "nope" }, KITS), "clan.noItem");
  assert.equal(no(s, "bob", { t: "clanStoreTake", item }, { full: ["bob"] }), "clan.storeNoRoom");
  assert.equal(no(s, "bob", { t: "clanStoreTake", item }, { seated: ["bob"] }), "clan.storeBusy");
  const r = run(s, "bob", { t: "clanStoreTake", item }, KITS);
  assert.deepEqual(store(r.state), []);
  assert.deepEqual(r.kit, [{ who: "bob", take: { type: "dash", left: 7, hp: null } }]);
});

test("ask: a member asks for a piece, an officer approves, the member gets it", () => {
  let s = run(band(), "ana", { t: "clanStorePut", type: "shield" }, KITS).state;
  const item = store(s)[0].item;
  assert.equal(no(s, "ana", { t: "clanStoreAsk", item }, KITS), "clan.noRight");
  assert.equal(no(s, "cez", { t: "clanStoreAsk", item: "nope" }, KITS), "clan.noItem");
  s = run(s, "cez", { t: "clanStoreAsk", item }, KITS).state;
  const ask = s.clans["c-1"].itemAsks[0];
  assert.equal(ask.by, "cez");
  assert.equal(no(s, "cez", { t: "clanStoreAsk", item }, KITS), "clan.askOpen");
  assert.equal(no(s, "cez", { t: "clanStoreOk", ask: ask.ask }, KITS), "clan.noRight");
  assert.equal(no(s, "bob", { t: "clanStoreOk", ask: ask.ask }, { full: ["cez"] }), "clan.storeNoRoom");
  assert.equal(no(s, "bob", { t: "clanStoreOk", ask: ask.ask }, { seated: ["cez"] }), "clan.storeBusy");
  const r = run(s, "bob", { t: "clanStoreOk", ask: ask.ask }, KITS);
  assert.deepEqual(store(r.state), []);
  assert.deepEqual(r.state.clans["c-1"].itemAsks, []);
  assert.deepEqual(r.kit, [{ who: "cez", take: { type: "shield", left: 7, hp: null } }]);
  assert.ok(r.touch.includes("cez"));
});

test("ask: refused leaves the piece in the store; a gone piece or a gone asker ends the ask", () => {
  let s = run(band(), "ana", { t: "clanStorePut", type: "shield" }, KITS).state;
  const item = store(s)[0].item;
  s = run(s, "cez", { t: "clanStoreAsk", item }, KITS).state;
  const ask = s.clans["c-1"].itemAsks[0].ask;
  const r = run(s, "bob", { t: "clanStoreNo", ask }, KITS);
  assert.equal(store(r.state).length, 1);
  assert.deepEqual(r.state.clans["c-1"].itemAsks, []);
  assert.equal(r.news[0].key, "clan.itemRefused");
  // the leader took the piece first: its asks end with it
  const taken = run(s, "ana", { t: "clanStoreTake", item }, KITS).state;
  assert.deepEqual(taken.clans["c-1"].itemAsks, []);
  assert.equal(no(taken, "bob", { t: "clanStoreOk", ask }, KITS), "clan.noAsk");
  // the asker left the clan: the ask cannot be approved
  const left = run(s, "cez", { t: "clanLeave" }, KITS).state;
  assert.equal(no(left, "bob", { t: "clanStoreOk", ask }, KITS), "clan.noAsk");
});

test("ask: runs out after askTtlMs", () => {
  let s = run(band(), "ana", { t: "clanStorePut", type: "shield" }, KITS).state;
  s = run(s, "cez", { t: "clanStoreAsk", item: store(s)[0].item }, KITS).state;
  const later = run(s, "ana", { t: "clanSay", text: "hi" }, KITS, 1000 + CFG.clan.askTtlMs + 1).state;
  assert.deepEqual(later.clans["c-1"].itemAsks, []);
});

test("a clan saved before the store gets an empty one", () => {
  const s = band();
  delete s.clans["c-1"].store;
  delete s.clans["c-1"].itemAsks;
  const r = run(s, "cez", { t: "clanStorePut", type: "bombs" }, KITS);
  assert.equal(store(r.state).length, 1);
});

test("clanMe: the store, the open item asks and the player's own backpack", () => {
  let s = run(band(), "ana", { t: "clanStorePut", type: "shield" }, KITS).state;
  s = run(s, "cez", { t: "clanStoreAsk", item: store(s)[0].item }, KITS).state;
  const held = (id) => (id === "cez" ? [{ type: "bombs", count: 2 }] : []);
  const me = clanMe(s, "cez", 1000, undefined, undefined, held);
  assert.equal(me.clan.store.length, 1);
  assert.equal(me.clan.itemAsks.length, 1);
  assert.deepEqual(me.kit, [{ type: "bombs", count: 2 }]);
  assert.deepEqual(clanMe(s, "cez", 1000).kit, []);
});
