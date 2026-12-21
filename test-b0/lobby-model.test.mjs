// lobby-model.test.mjs — task 6: the lobby as a state model (rowsOf: what
// each row reads and offers) and a table of commands (what each pick hands
// onPick). No DOM: the view is not built here. Owner 2026-11-28: the lobby
// has one button, ENTER (your maze on the world map); MY MAZE, MY ROOM, the
// room list with JOIN / WATCH and the owned-maze rows are gone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { initial, update, createStore, rowsOf, panelOf } from "../src/app/lobby/model.js";
import { BASE_TABLES } from "../src/config/layers/index.js";
import { createCommands } from "../src/app/lobby/commands.js";
import { createLobby } from "../src/app/lobby.js";
import { t } from "../src/lang/index.js";

const S0 = (o) => ({ ...initial(), open: true, ...o });
const kinds = (rows) => rows.map((r) => r.kind);

// ---- rowsOf ----

test("rowsOf: only ENTER", () => {
  const rows = rowsOf(initial());
  assert.equal(rows.length, 1);
  const [r] = rows;
  assert.equal(r.kind, "maze");
  assert.equal(r.label, t("lobby.enter"));
  assert.equal(r.info, t("lobby.enterSub"));
  assert.deepEqual(r.actions.map((a) => a.x), ["maze"]);
  assert.equal(r.mine, true);
});

test("rowsOf: ENTER says won when the tab owns its maze", () => {
  assert.equal(rowsOf(update.owned(S0(), true))[0].info, t("conquest.won"));
});

test("rowsOf: a refusal shows above ENTER", () => {
  const rows = rowsOf(update.refused(initial(), "refused.private"));
  assert.deepEqual(kinds(rows), ["error", "maze"]);
  assert.equal(rows[0].label, t("refused.private"));
  assert.deepEqual(rows[0].actions, []);
});

test("rowsOf: a dead relay comes after the refusal, both above ENTER; a list clears it", () => {
  let S = update.refused(S0(), "refused.private");
  S = update.rooms(S, null);
  assert.deepEqual(kinds(rowsOf(S)), ["error", "error", "maze"]);
  assert.equal(rowsOf(S)[1].label, t("lobby.noRooms"));
  assert.deepEqual(kinds(rowsOf(update.rooms(S, []))), ["error", "maze"]);
});

test("rowsOf: rooms on the list add no rows", () => {
  const rooms = [{ code: "MZ-A", kind: "owned", owner: "alpha", attackers: 2 },
                 { code: "R1", players: 1, N: 4, state: "x" }];
  const rows = rowsOf(update.rooms(S0(), rooms));
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, "maze");
});

test("lobby: the MY ROOM machine layer is gone", () => {
  assert.equal(BASE_TABLES.lobby, undefined);
  assert.ok(!existsSync(new URL("../src/config/layers/lobby.json", import.meta.url)));
  assert.ok(!existsSync(new URL("../src/core/machine/lobby.js", import.meta.url)));
});

test("panelOf: title with the nick when there is one, the hint, the bar", () => {
  assert.deepEqual(panelOf("ABC123", ""), { title: "YOU: ABC123", hint: "display name — maps to ID ABC123 (optional)",
                                            nick: "", close: "CLOSE MENU" });
  assert.equal(panelOf("ABC123", "zed").title, "YOU: ABC123 · zed");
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
  const shell = { setNick: (v) => nicks.push(v),
                  fetchRooms: async () => (o.rooms === undefined ? [] : o.rooms) };
  const cmd = createCommands({ store, shell, fetch: async () => null, onPick: (p) => picks.push(p),
                               onRooms: (l) => seenRooms.push(l), onClose: () => closes.push(1) });
  return { store, cmd, picks, closes, nicks, seenRooms };
}

test("commands: only refresh/close/maze/nick/saveNick", () => {
  assert.deepEqual(Object.keys(rig().cmd).sort(), ["close", "maze", "nick", "refresh", "saveNick"]);
});

test("commands: maze closes, then picks", () => {
  const R = rig();
  R.cmd.maze();
  assert.equal(R.store.get().open, false);
  assert.deepEqual(R.picks, [{ kind: "maze" }]);
  assert.equal(R.closes.length, 1);
});

test("commands: refresh feeds onRooms, a dead relay sets the error; closed = no fetch", async () => {
  const list = [{ code: "A", players: 1, N: 4 }];
  const R = rig({ rooms: list, state: { err: "lobby.noRooms" } });
  await R.cmd.refresh();
  assert.equal(R.store.get().err, "");
  assert.equal("rooms" in R.store.get(), false, "the state keeps no list");
  assert.deepEqual(R.seenRooms, [list]);
  const D = rig({ rooms: null });
  await D.cmd.refresh();
  assert.equal(D.store.get().err, "lobby.noRooms");
  assert.deepEqual(D.seenRooms, []);
  const C = rig({ rooms: list, state: { open: false } });
  await C.cmd.refresh();
  assert.deepEqual(C.seenRooms, []);
});

test("commands: nick hands the value to the shell", () => {
  const R = rig();
  R.cmd.nick({ value: "zed" });
  assert.deepEqual(R.nicks, ["zed"]);
});

test("createLobby exposes the command table and the old API, without setMine", () => {
  const root = { addEventListener(){}, removeEventListener(){}, classList: { add(){}, remove(){} } };
  const L = createLobby({ root, shell: {}, fetch: async () => null, onPick(){} });
  assert.deepEqual(Object.keys(L.cmd).sort(), ["close", "maze", "nick", "refresh", "saveNick"]);
  for (const k of ["open", "close", "refresh", "isOpen", "setRefused", "setOwned", "dispose"])
    assert.equal(typeof L[k], "function", k);
  assert.equal(L.setMine, undefined);
});

// owner 2026-12-12: ENTER waits until the 3D models are in, and says how far they are
test("rowsOf: while the models load ENTER is a row that can't be clicked", async () => {
  const { rowsOf, update, initial } = await import("../src/app/lobby/model.js");
  const S = update.loading(initial(), { done: 1, all: 2, mb: "4.0" });
  const [row] = rowsOf(S);
  assert.equal(row.kind, "wait"); assert.deepEqual(row.actions, []);
  assert.equal(rowsOf(update.loading(S, null)).at(-1).kind, "maze");
});
