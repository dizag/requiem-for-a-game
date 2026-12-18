// relay-welcome.test.mjs — the page's welcome (src/adapters/net-relay/
// relay-bundles.js onWelcome), owner 2026-12-05 ("refused" on the way into
// another maze): an owner who enters an empty neighbour square through a
// portal gets that square's fresh room.
//  1. the page names its map by file ("x.txt"), the relay names a square's
//     room by its form ("x"): the same map, no "different map" death;
//  2. a really different map still dies;
//  3. the owner's own snap is the base of its own (owned) room only, never
//     of a grey square it enters.
import { test } from "node:test";
import assert from "node:assert/strict";
import { installBundles } from "../src/adapters/net-relay/relay-bundles.js";

const SNAP = { tick: 9, hash: 7, data: { v: 3 } };
// a context with just what onWelcome reads; open() returns what it resolves
function ctx(S) {
  const R = { S: { mode: "conquest", map: "maze-28x31-portals.txt", home: null, ...S },
              mapId: "", died: null, res: null };
  R.die = (key) => { R.died = key; R.S.dead = true; };
  R.refuseSeat = R.die;
  R.rulesDiffer = () => false;
  R.addPending = () => {};
  R.netSend = () => {};
  R.linkReseat = R.linkStart = () => {};   // the frame link port (relay-link.js)
  R.note = () => {};
  R.resolveOpen = (v) => { R.res = v; };
  installBundles(R);
  return R;
}
const welcome = (m) => ({ t: "welcome", role: 0, seed: 5, N: 8, map: "maze-28x31-portals",
                          mode: "conquest", worldOpts: { mode: "conquest" }, plugins: [], ...m });

test("a square's form and the page's file name are one map", () => {
  const R = ctx({});
  R.onWelcome(welcome({}));
  assert.equal(R.died, null, "the page died on its own map: " + R.died);
  assert.equal(R.res.seat, 0);
});

test("another map still dies", () => {
  const R = ctx({});
  R.onWelcome(welcome({ map: "maze-28x31" }));
  assert.equal(R.died, "net.diffMap");
});

test("my snap is the base of my own maze only", () => {
  const home = { code: "MAZE-AAAA0000", owned: true, snap: SNAP };
  const grey = ctx({ home });
  grey.onWelcome(welcome({}));
  assert.equal(grey.res.base, undefined, "my maze was built on a grey square");
  const mine = ctx({ home });
  mine.onWelcome(welcome({ owned: true }));
  assert.deepEqual(mine.res.base, SNAP.data);
  assert.equal(mine.res.snap, SNAP);
});
