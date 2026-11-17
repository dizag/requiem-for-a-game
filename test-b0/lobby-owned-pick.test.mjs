// lobby-owned-pick.test.mjs — siege Task 21 (found by test-b0/test-siege.py):
// an owned maze is a conquest room (the relay's welcome and bundles say
// mode "conquest"); a page that enters it with the classic mode dies on
// "DIFFERENT RULES" (relay-net rulesDiffer). So every entry the page makes
// into an owned maze carries mode "conquest": the lobby's owned rows
// (ATTACK, ENTER by join, WATCH) pass it in the pick. Plain rooms do not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLobby } from "../src/app/lobby.js";
import { initial, rowsOf } from "../src/app/lobby/model.js";

function fakeLobby(rooms){
  const picks = [];
  let onClick = null;
  const root = {
    innerHTML: "", classList: { add(){}, remove(){} },
    addEventListener(k, f){ if (k === "click") onClick = f; },
    querySelector(){ return null; },
  };
  const shell = { myId: () => "ABC123", myNick: () => "", createCode: () => "X",
                  fetchRooms: async () => rooms };
  const lobby = createLobby({ root, shell, fetch: async () => null, onPick: (p) => picks.push(p) });
  // a click on a button with these attributes (the delegate reads data-*)
  const click = (attrs) => {
    const b = { getAttribute: (k) => (k in attrs ? attrs[k] : null) };
    b.closest = () => b;
    onClick({ target: b, preventDefault(){} });
  };
  return { lobby, root, picks, click };
}

const OWNED = { code: "MAZE-ABCD", kind: "owned", owner: "alpha", attackers: 1 };
const PLAIN = { code: "ROOM1", name: "r", players: 1, N: 4, join: true, live: true };

test("owned rows carry data-mode=conquest on their entry buttons; plain rows do not", () => {
  // task 6: the buttons are drawn from rowsOf's plain data (the view copies
  // x / code / mode onto data-x / data-code / data-mode as they are)
  const rows = rowsOf({ ...initial(), open: true, rooms: [OWNED, PLAIN] });
  const owned = rows.find((r) => r.kind === "owned");
  assert.deepEqual(owned.actions.map(({ x, code, mode }) => ({ x, code, mode })),
                   [{ x: "join", code: "MAZE-ABCD", mode: "conquest" }]);
  const plain = rows.find((r) => r.actions.some((a) => a.code === "ROOM1"));
  assert.ok(plain, "the plain room has an entry");
  for (const a of plain.actions) assert.equal(a.mode, undefined, "a plain room's button has no mode");
});

test("ATTACK / WATCH on an owned row pick mode conquest", () => {
  const L = fakeLobby([]);
  L.click({ "data-x": "join", "data-code": "MAZE-ABCD", "data-mode": "conquest" });
  L.click({ "data-x": "watch", "data-code": "MAZE-ABCD", "data-mode": "conquest" });
  assert.deepEqual(L.picks, [{ kind: "join", code: "MAZE-ABCD", mode: "conquest" },
                             { kind: "watch", code: "MAZE-ABCD", mode: "conquest" }]);
});

test("a plain room's JOIN / WATCH pick no mode (as before)", () => {
  const L = fakeLobby([]);
  L.click({ "data-x": "join", "data-code": "ROOM1" });
  L.click({ "data-x": "watch", "data-code": "ROOM1" });
  assert.deepEqual(L.picks, [{ kind: "join", code: "ROOM1" }, { kind: "watch", code: "ROOM1" }]);
});
