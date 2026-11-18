// lobby-model.test.mjs — task 6: the lobby as a state model (rowsOf: what
// each row reads and offers) and a table of commands (what each pick hands
// onPick). No DOM: the view is not built here. State machine Task 15: MY
// ROOM's state (myRoomState) is the machine's lobby layer,
// lobby[state][room][mine] by the exclusive states myRoomNone / myRoomDone /
// myRoomLive (no first match, no list order); only the machine decides (no
// old decision engine, state machine Task 16).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { initial, update, createStore, rowsOf, panelOf, myRoomState } from "../src/app/lobby/model.js";
import { loadPlugins } from "../src/core/plugins.js";
import { createMachine } from "../src/core/machine/machine.js";
import { BASE_TABLES } from "../src/config/layers/index.js";
import { createCommands } from "../src/app/lobby/commands.js";
import { createLobby } from "../src/app/lobby.js";

const S0 = (o) => ({ ...initial(), open: true, ...o });
const kinds = (rows) => rows.map((r) => r.kind);
const acts = (row) => row.actions.map((a) => [a.x, a.text]);
const LIVE = "тече";

// ---- rowsOf ----

test("rowsOf: an empty state -> MY MAZE, SOLO, MY ROOM (new), each a button row", () => {
  const rows = rowsOf(S0());
  assert.deepEqual(kinds(rows), ["maze", "solo", "myRoom"]);
  assert.deepEqual(rows.map((r) => [r.label, r.info, r.actions[0].x]), [
    ["MY MAZE", "conquer your own maze · you alone", "maze"],
    ["SOLO", "classic, offline", "solo"],
    ["MY ROOM — open a private maze", "you play at once · others can join", "create"],
  ]);
  for (const r of rows) assert.equal(r.mine, true);
});

test("rowsOf: MY MAZE says won when the tab owns its maze", () => {
  assert.equal(rowsOf(update.owned(S0(), true))[0].info, "THE MAZE IS YOURS");
});

test("rowsOf: a refusal and a dead relay come first, as error rows, refusal first", () => {
  let S = update.refused(S0(), "lobby.myRoom", { code: "Q1" });
  S = update.rooms(S, null);
  const rows = rowsOf(S);
  assert.deepEqual(kinds(rows).slice(0, 2), ["error", "error"]);
  assert.equal(rows[0].label, "MY ROOM · Q1");
  assert.equal(rows[1].label, "no rooms from the relay — is the server up?");
  assert.deepEqual(rows[0].actions, []);
  // a list clears the dead-relay line, the refusal stays until reset
  const back = rowsOf(update.rooms(S, []));
  assert.deepEqual(kinds(back), ["error", "maze", "solo", "myRoom"]);
  assert.deepEqual(kinds(rowsOf(update.refused(update.rooms(S, []), ""))), ["maze", "solo", "myRoom"]);
});

test("rowsOf: MY ROOM — none / done (gone or stalled) / live", () => {
  const none = rowsOf(S0())[2];
  assert.equal(none.label, "MY ROOM — open a private maze");
  const gone = rowsOf(S0({ mine: "ME-1" }))[2];
  assert.deepEqual([gone.kind, gone.label, gone.info, gone.actions[0].x],
                   ["myRoom", "MY ROOM — finished", "press to open a new one", "create"]);
  const stalled = rowsOf(S0({ mine: "ME-1", rooms: [{ code: "ME-1", players: 1, N: 4, join: false }] }))[2];
  assert.equal(stalled.label, "MY ROOM — finished");
  const liveRows = rowsOf(S0({ mine: "ME-1", rooms: [{ code: "ME-1", players: 1, N: 4, state: "x" }] }));
  assert.equal(liveRows.length, 3, "my room is not listed twice");
  const live = liveRows[2];
  assert.deepEqual([live.kind, live.label, live.info], ["room", "MY ROOM · ME-1", "1/4 · open"]);
  assert.deepEqual(live.actions, [{ x: "join", code: "ME-1", text: "JOIN", alt: false }]);
});

// ---- myRoomState (the lobby layer) ----

const ROW = (o) => ({ code: "ME-1", players: 1, N: 4, ...o });

test("myRoomState: no room of mine -> none, whatever the row", () => {
  assert.equal(myRoomState(S0(), undefined), "none");
  assert.equal(myRoomState(S0({ mine: "" }), ROW()), "none");
  assert.equal(myRoomState(S0({ mine: "" }), ROW({ join: false })), "none");
});

test("myRoomState: my room gone or stalled -> done", () => {
  assert.equal(myRoomState(S0({ mine: "ME-1" }), undefined), "done");
  assert.equal(myRoomState(S0({ mine: "ME-1" }), ROW({ join: false })), "done");
});

test("myRoomState: my room listed and not stalled -> live", () => {
  assert.equal(myRoomState(S0({ mine: "ME-1" }), ROW()), "live");
  assert.equal(myRoomState(S0({ mine: "ME-1" }), ROW({ join: true })), "live");
  assert.equal(myRoomState(S0({ mine: "ME-1" }), ROW({ state: LIVE, holes: [] })), "live");
});

test("lobby: decided by the machine's layer only", () => {
  const src = readFileSync(new URL("../src/app/lobby/model.js", import.meta.url), "utf8");
  assert.match(src, /machine\/machine\.js"/);
  assert.doesNotMatch(src, /decide\.js|rules\//);
  assert.doesNotMatch(src, /decisions\//);
  assert.ok(!existsSync(new URL("../src/config/decisions/lobby.json", import.meta.url)));
});

test("lobby: one row per state, only room.mine, no default row", () => {
  const { "//": note, ...rows } = BASE_TABLES.lobby;
  assert.equal(typeof note, "string");
  assert.deepEqual(Object.keys(rows), ["myRoomNone", "myRoomDone", "myRoomLive"]);
  for (const s of Object.keys(rows)){
    assert.deepEqual(Object.keys(rows[s]), ["room"], s);
    assert.deepEqual(Object.keys(rows[s].room), ["mine"], s);
  }
});

test("lobby: exactly one state holds for every combination", () => {
  const M = createMachine(loadPlugins([]).machine);
  const names = M.rowStates("lobby", "room", "mine");
  for (const mine of ["", "ME-1"])
    for (const r of [undefined, ROW(), ROW({ join: false }), ROW({ join: true })])
      assert.equal(M.states(undefined, { S: S0({ mine }), r }, names).length, 1, JSON.stringify({ mine, r }));
});

test("lobby: the loader refuses a row other than room by mine", () => {
  const base = loadPlugins([]).machine;
  const load = (layers) => () => createMachine({ ...base, sources: [...base.sources, { id: "odd", layers }] });
  assert.throws(load({ lobby: { myRoomLive: { hero: { mine: [["asRoomLive"]] } } } }), /myRoomLive has hero, not room/);
  assert.throws(load({ lobby: { myRoomDone: { room: { yours: [["asRoomDone"]] } } } }), /myRoomDone has yours, not a lobby room/);
});

test("rowsOf: a stalled room has no actions", () => {
  const r = rowsOf(S0({ rooms: [{ code: "S1", players: 2, N: 4, join: false, state: LIVE }] }))[3];
  assert.deepEqual([r.kind, r.label, r.info, r.actions], ["stalled", "S1", "2/4 · live · stalled — no entry", []]);
});

test("rowsOf: a full open room reads full, no buttons; name and #hid in the label", () => {
  const r = rowsOf(S0({ rooms: [{ code: "F1", name: "fun", hid: "7", players: 4, N: 4, state: "x" }] }))[3];
  assert.deepEqual([r.kind, r.label, r.info, r.actions], ["room", "fun · #7", "4/4 · open · full", []]);
});

test("rowsOf: a live room — JOIN only with a hole, WATCH always (alt)", () => {
  const holed = rowsOf(S0({ rooms: [{ code: "L1", players: 3, N: 4, state: LIVE, holes: [2] }] }))[3];
  assert.equal(holed.info, "3/4 · live");
  assert.deepEqual(holed.actions, [{ x: "join", code: "L1", text: "JOIN", alt: false },
                                   { x: "watch", code: "L1", text: "WATCH", alt: true }]);
  const tight = rowsOf(S0({ rooms: [{ code: "L2", players: 4, N: 4, state: LIVE, holes: [] }] }))[3];
  assert.equal(tight.info, "4/4 · live · watch only");
  assert.deepEqual(acts(tight), [["watch", "WATCH"]]);
});

test("rowsOf: an owned maze — ATTACK for an outsider; ENTER/WATCH for the owner, mode conquest", () => {
  const A = { code: "MZ-A", kind: "owned", owner: "alpha", attackers: 2 };
  const B = { code: "MZ-B", kind: "owned", owner: "beta" };
  const out = rowsOf(S0({ rooms: [A] }))[3];
  assert.deepEqual([out.kind, out.label, out.info, out.mine], ["owned", "MZ-A · alpha", "UNDER ATTACK (2)", false]);
  assert.deepEqual(out.actions, [{ x: "join", code: "MZ-A", mode: "conquest", text: "ATTACK", alt: false }]);
  // the owner: its home code enters as MY MAZE, another maze it took as a join
  const S = update.mine(S0({ rooms: [A, B] }), ["MZ-A", "MZ-B"], "MZ-A");
  const [home, other] = rowsOf(S).slice(3);
  assert.equal(home.mine, true);
  assert.equal(other.info, "CONQUERED");
  assert.deepEqual(home.actions, [{ x: "maze", code: "MZ-A", mode: "conquest", text: "ENTER", alt: false },
                                  { x: "watch", code: "MZ-A", mode: "conquest", text: "WATCH", alt: true }]);
  assert.deepEqual(other.actions.map((a) => [a.x, a.mode]), [["join", "conquest"], ["watch", "conquest"]]);
});

test("panelOf: title with the nick when there is one, the hint, the bar", () => {
  assert.deepEqual(panelOf("ABC123", ""), { title: "ROOMS · YOU: ABC123", hint: "display name — maps to ID ABC123 (optional)",
                                            nick: "", refresh: "REFRESH", close: "CLOSE MENU" });
  assert.equal(panelOf("ABC123", "zed").title, "ROOMS · YOU: ABC123 · zed");
});

test("the model is pure: an update returns a new state, the old one unchanged", () => {
  const a = S0();
  const b = update.owned(a, true);
  assert.equal(a.owned, false);
  assert.equal(b.owned, true);
});

// ---- commands ----

function rig(o = {}){
  const picks = [], closes = [], nicks = [], seenRooms = [];
  const store = createStore(S0(o.state));
  const shell = { createCode: (list) => "ME-1@" + list.length, setNick: (v) => nicks.push(v),
                  fetchRooms: async () => (o.rooms === undefined ? [] : o.rooms) };
  const cmd = createCommands({ store, shell, fetch: async () => null, onPick: (p) => picks.push(p),
                               onRooms: (l) => seenRooms.push(l), onClose: () => closes.push(1) });
  return { store, cmd, picks, closes, nicks, seenRooms };
}

test("commands: maze / solo close, then pick", () => {
  const R = rig();
  R.cmd.maze();
  assert.equal(R.store.get().open, false);
  R.cmd.solo();
  assert.deepEqual(R.picks, [{ kind: "maze" }, { kind: "solo" }]);
  assert.equal(R.closes.length, 2);
});

test("commands: create picks the shell's code and remembers MY ROOM", () => {
  const R = rig({ state: { rooms: [{ code: "X" }] } });
  R.cmd.create();
  assert.deepEqual(R.picks, [{ kind: "create", code: "ME-1@1" }]);
  assert.equal(R.store.get().mine, "ME-1");
  assert.equal(R.store.get().open, false);
});

test("commands: join / watch — {code} for a plain room, {code, mode} for an owned one, nothing without a code", () => {
  const R = rig();
  R.cmd.join({ code: "R1", mode: null });
  R.cmd.watch({ code: "R1" });
  R.cmd.join({ code: "MZ", mode: "conquest" });
  R.cmd.watch({ code: "MZ", mode: "conquest" });
  R.cmd.join({ code: null });
  assert.deepEqual(R.picks, [{ kind: "join", code: "R1" }, { kind: "watch", code: "R1" },
                             { kind: "join", code: "MZ", mode: "conquest" },
                             { kind: "watch", code: "MZ", mode: "conquest" }]);
  assert.equal(R.closes.length, 4);
});

test("commands: refresh fills rooms (and onRooms), a dead relay sets the error; closed = no fetch", async () => {
  const list = [{ code: "A", players: 1, N: 4 }];
  const R = rig({ rooms: list });
  await R.cmd.refresh();
  assert.deepEqual(R.store.get().rooms, list);
  assert.equal(R.store.get().err, "");
  assert.deepEqual(R.seenRooms, [list]);
  const D = rig({ rooms: null, state: { rooms: list } });
  await D.cmd.refresh();
  assert.equal(D.store.get().err, "lobby.noRooms");
  assert.deepEqual(D.store.get().rooms, list, "a dead relay keeps the last list");
  assert.deepEqual(D.seenRooms, []);
  const C = rig({ rooms: list, state: { open: false } });
  await C.cmd.refresh();
  assert.deepEqual(C.store.get().rooms, []);
});

test("commands: nick hands the value to the shell", () => {
  const R = rig();
  R.cmd.nick({ value: "zed" });
  assert.deepEqual(R.nicks, ["zed"]);
});

test("createLobby exposes the command table and the old API", () => {
  const root = { addEventListener(){}, removeEventListener(){}, classList: { add(){}, remove(){} } };
  const L = createLobby({ root, shell: {}, fetch: async () => null, onPick(){} });
  assert.deepEqual(Object.keys(L.cmd).sort(), ["close", "create", "join", "maze", "nick", "refresh", "solo", "watch"]);
  for (const k of ["open", "close", "refresh", "isOpen", "setRefused", "setOwned", "setMine", "dispose"])
    assert.equal(typeof L[k], "function", k);
});
