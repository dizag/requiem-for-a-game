// admin-view-paint.test.mjs — admin page Task 6 fix round 1: one map card
// whose paint throws must not stop the other cards (src/app/admin/view.js
// paintCards). Stub elements, no DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { paintCards } from "../src/app/admin/view.js";

function stubCard(){
  const canvas = { hidden: false }, why = { textContent: "" };
  return { canvas, why, querySelector: (sel) => (sel === "canvas" ? canvas : why) };
}

test("paintCards: a card that throws is blanked with a reason; the others still paint", () => {
  const painted = [];
  const cards = [
    { paint: (cv) => painted.push(["a", cv]) },
    { paint: () => { throw new Error("boom"); } },
    { paint: null },
    { paint: (cv) => painted.push(["d", cv]) },
  ];
  const els = cards.map(stubCard);
  paintCards(els, cards);
  assert.deepEqual(painted.map(p => p[0]), ["a", "d"]);
  assert.equal(painted[0][1], els[0].canvas);
  assert.equal(els[1].canvas.hidden, true);
  assert.match(els[1].why.textContent, /boom/);
  assert.equal(els[0].canvas.hidden, false);
  assert.equal(els[3].why.textContent, "");
});
