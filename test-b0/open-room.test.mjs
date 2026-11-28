// open-room.test.mjs — MY ROOM is an open maze with corner flags (owner
// 2026-11-28: "идеята е че когато спечелиш 4те знамена почваш да
// контролираш духовете"): the seat whose move won it is its owner — it may
// send `own` and then commands the ghosts; the room row carries mode.
import { test } from "node:test";
import assert from "node:assert/strict";

const { winnerSeat } = await import("../src/core/machine/util.js");
const coreCmds = (await import("../src/plugins/core-cmds/index.js")).default;
const { rowsOf, initial } = await import("../src/app/lobby/model.js");

const won = (finisher, ownerSeat = 0) => ({
  mode: "conquest", state: "win", conquered: true, ownerSeat,
  finisher: () => finisher, entered: 0, enterOwned(){ this.entered++; },
});

test("winnerSeat: the finisher of a won maze, else the owner's seat", () => {
  assert.equal(winnerSeat(won(2)), 2);
  assert.equal(winnerSeat(won(-1)), 0, "nobody finished: the owner");
  assert.equal(winnerSeat({ ownerSeat: 0, conquered: false, finisher: () => 3 }), 0, "not won yet");
  assert.equal(winnerSeat({ ownerSeat: 1, conquered: true }), 1, "no portals plugin");
});

test("own: only the winner may take the maze; it becomes the owner", () => {
  const own = coreCmds.cmds.own;
  const w = won(2);
  assert.equal(own.check(w, 0), false, "the creator did not win");
  assert.equal(own.check(w, 2), true);
  own.apply(w, 2);
  assert.equal(w.ownerSeat, 2);
  assert.equal(w.entered, 1);
});

test("lobby: an open maze's row sends JOIN / WATCH with mode conquest", () => {
  const S = { ...initial(), rooms: [{ code: "AB", name: "a maze", players: 1, N: 4,
                                       state: "тече", join: true, mode: "conquest" }] };
  const row = rowsOf(S).find(r => r.actions.some(a => a.code === "AB"));
  assert.ok(row, "listed");
  for (const a of row.actions) assert.equal(a.mode, "conquest", a.x);
});
