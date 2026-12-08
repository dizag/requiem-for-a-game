// test-b0/dir-codes.test.mjs — dirCodes lands the queued want on the pressed direction.
import test from "node:test";
import assert from "node:assert/strict";
import { dirCodes } from "../src/app/dir-codes.js";

const apply = (h, want, codes) => codes.reduce((w, c) =>
  c === 1 ? (w + 3) % 4 : c === 2 ? (w + 1) % 4 : (h + 2) % 4, want);

test("every h, want, d ends on d", () => {
  for (let h = 0; h < 4; h++) for (let want = 0; want < 4; want++) for (let d = 0; d < 4; d++)
    assert.equal(apply(h, want, dirCodes({ h, want }, d)), d, `h${h} w${want} d${d}`);
});
test("W heading N with E queued is not a U-turn", () => {
  assert.deepEqual(dirCodes({ h: 0, want: 1 }, 3), [2, 2]);
});
test("back and same", () => {
  assert.deepEqual(dirCodes({ h: 0, want: 0 }, 2), [3]);
  assert.deepEqual(dirCodes({ h: 1, want: 1 }, 1), []);
});
test("two presses before the tick end on the second", () => {
  const h = 0; let want = 0;
  const a = dirCodes({ h, want }, 1); want = apply(h, want, a);
  const b = dirCodes({ h, want }, 2); want = apply(h, want, b);
  assert.equal(want, 2);
});
