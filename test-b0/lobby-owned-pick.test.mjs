// lobby-owned-pick.test.mjs — siege Task 21 (found by test-b0/test-siege.py):
// an owned maze is a conquest room (the relay's welcome and bundles say
// mode "conquest"); a page that enters it with the classic mode dies on
// "DIFFERENT RULES" (relay-net rulesDiffer). So every entry the page makes
// into an owned maze carries mode "conquest": the lobby's owned rows
// (ATTACK, ENTER by join, WATCH) pass it in the pick. Plain rooms do not.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLobby } from "../src/app/lobby.js";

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

test("owned rows carry data-mode=conquest on their entry buttons; plain rows do not", async () => {
  const L = fakeLobby([OWNED, PLAIN]);
  L.lobby.open();
  await new Promise((r) => setTimeout(r, 0));
  const html = L.root.innerHTML;
  L.lobby.close();
  // the list is in the first draw only after refresh: draw the list again
  const L2 = fakeLobby([OWNED, PLAIN]);
  let list = "";
  L2.root.querySelector = () => ({ set innerHTML(v){ list = v; } });
  L2.lobby.open();
  await new Promise((r) => setTimeout(r, 10));
  L2.lobby.close();
  assert.match(list, /data-x="join" data-code="MAZE-ABCD" data-mode="conquest"/);
  assert.doesNotMatch(list, /data-code="ROOM1" data-mode/);
  assert.ok(html.length > 0);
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
