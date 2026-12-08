// command-sync.test.mjs — the COMMAND panel keeps its group in step with the
// View (syncFromView: the dead leave the group; nothing is re-read) and
// owns no per-ghost memory any more (ghost-command Task 5). No DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { newState, pressGhost, syncFromView } from "../src/adapters/hud-dom/command-orders.js";

const view = (eaten = []) => ({ cols: 10, rows: 10, maze: new Array(100).fill(0),
  ghosts: [0, 1, 2].map(i => ({ ci: i, eaten: eaten.includes(i) })), plugins: {}, tick: 0 });

test("syncFromView: an eaten ghost leaves the group, a ghost taken out stays out", () => {
  const S = newState(view());
  pressGhost(S, 1);
  assert.equal(syncFromView(S, view([2])), true);
  assert.deepEqual([...S.sel], [0]);
  assert.equal(syncFromView(S, view([2])), false, "nothing changed");
});

test("syncFromView: a ghost gone from the View leaves the group; a fresh state ignores a null View", () => {
  const S = newState(view());
  assert.equal(syncFromView(S, { ...view(), ghosts: [{ ci: 0 }] }), true);
  assert.deepEqual([...S.sel], [0]);
  assert.equal(newState(null).sel.size, 0);
});
