// page-state.test.mjs — SOLID split Task 15: PageState owns the page's
// session variables (no services, no DOM).
import { test } from "node:test";
import assert from "node:assert/strict";
import { PageState } from "../src/app/session/page-state.js";

test("takeWarm hands the warm socket once", () => {
  const w = { url: "ws://x/room", ws: {}, open: false };
  const s = new PageState({ warm: w });
  assert.equal(s.takeWarm(), w);
  assert.equal(s.takeWarm(), null);
  assert.equal(s.warm, null);
});

test("starts empty and keeps what it is given", () => {
  const s = new PageState();
  assert.equal(s.cur, null); assert.equal(s.owned, false); assert.equal(s.lastSnap, null);
  assert.equal(s.homeCode, ""); assert.equal(s.curCode, ""); assert.equal(s.presence, null);
  assert.equal(s.lobby, null); assert.equal(s.takeWarm(), null);
  s.addMine("MAZE-A"); s.addMine("MAZE-B"); s.dropMine("MAZE-A");
  assert.equal(s.isMine("MAZE-A"), false); assert.equal(s.isMine("MAZE-B"), true);
  assert.deepEqual([...s.mine], ["MAZE-B"]);
  const mine = s.mine; s.addMine("MAZE-C");
  assert.equal(s.mine, mine);           // the same Set (the lobby keeps it)
  s.homeCode = "H"; s.curCode = "C"; s.owned = true;
  assert.equal(s.homeCode, "H"); assert.equal(s.curCode, "C"); assert.equal(s.owned, true);
});
