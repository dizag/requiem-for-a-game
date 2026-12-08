// reports-path.test.mjs — economy plan 2026-11-21, Task 5: the agreed
// reports (w.reports) leave the core as {t:"K"}, and the relay-only kinds.
//  1. core: w.reports exists on a built world, w.beginTick() clears it,
//     stepTick does not (pre-flight F1), and it is in neither serialize nor
//     wireHash;
//  2. app: the loop clears the reports at the start of every net tick and
//     sends each one once, after stepTick, with the tick and the wireHash —
//     a report pushed by a cmd applied in the same net tick included (F1);
//     a report alone does not make the steward snap;
//  3. page: the relay-only kinds (give among them, as portalIn) are refused
//     by the page's stamp path; the page's and the relay's lists match.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { createLoop } from "../src/app/loop.js";
import { createRelayNet, RELAY_ONLY, relayOnly } from "../src/adapters/net-relay/relay-net.js";
import { cellOf } from "../src/core/machine/util.js";

const require = createRequire(import.meta.url);
const Core = await import("./fixtures/core.mjs");
const LIMITS = require("../server/config/relay-limits.cjs");

const KINDS = ["portalIn", "pkgPlace", "pkgDrop", "pkgClear", "carry", "kit", "give", "tempo", "baitSet", "baitClear", "packTake"];

// ---- 1. core ----
test("reports clear each tick and stay out of the hash", () => {
  const w = Core.createWorld({ seed: 11 });
  assert.deepEqual(w.reports, [], "a built world has no reports array");
  w.start();
  const h0 = w.wireHash(), s0 = w.serialize();
  w.reports.push({ k: "pkgPlaced", ref: "1,1", x: 1, y: 1 });
  assert.equal(w.wireHash(), h0, "a report changed the wireHash");
  assert.equal(w.serialize(), s0, "a report is serialized");
  // F1: stepTick keeps what the cmds of this tick pushed
  w.stepTick([0]);
  assert.equal(w.reports.length, 1, "stepTick cleared the reports");
  w.beginTick();
  assert.deepEqual(w.reports, [], "beginTick did not clear the reports");
});

// ---- 2. app (fake net) ----
const fakeRender = () => ({ mount() {}, dispose() {}, frame() {} });
const fakeHud = () => ({ update() {}, dispose() {} });
function fakeNet(opened) {
  const N = { cb: null, outs: [], reps: [], snaps: 0, exec: 0, steward: 0 };
  N.net = {
    onTick(f){ N.cb = f; }, onResume() {}, onCarry() {},
    open: async () => opened,
    advance(){ return 0; }, startNow() {}, sendCode(){ return true; },
    sendCmd(){ return false; }, sendCmdAs(){ return false; },
    sendOutcome(tick, r, h){ N.outs.push({ tick, r, h }); return true; },
    sendReport(tick, r, h){ N.reps.push({ tick, r, h }); return true; },
    sendSnap(){ N.snaps++; return true; },
    setHidden() {},
    status: () => ({ msg: "", dead: false, watch: false, owned: false, seat: 0,
                     exec: N.exec, steward: N.steward }),
    close: async () => {},
  };
  N.tick = (cmds = []) => { const r = N.cb(N.exec, [0], cmds, [], false); N.exec++; return r; };
  return N;
}

test("loop sends each report once with the tick and hash", async () => {
  const N = fakeNet({ seat: 0, N: 1, seed: 5 });
  const loop = createLoop({ core: Core, net: N.net, render: fakeRender(), hud: fakeHud(),
    room: { code: "MAZE-K", opts: { create: true } } });
  await loop.start({ frames: false });
  const w = loop.world();
  w.start();
  N.tick();                                    // a quiet tick: nothing to send
  assert.equal(N.reps.length, 0);
  const snaps0 = N.snaps;
  // a stale report (left from before this net tick) is cleared, never sent
  w.reports.push({ k: "stale" });
  // pkgPlace (a relay-only cmd, delivered here as the relay stamped it)
  // pushes pkgPlaced while the cmds of this tick are applied, BEFORE stepTick
  const at = cellOf(w.heroes[0]);
  const T = N.exec;
  N.tick([[0, { k: "pkgPlace", x: at.x, y: at.y }]]);
  assert.equal(N.reps.length, 1, "the cmd's report was not sent once");
  assert.equal(N.reps[0].tick, T);
  assert.equal(N.reps[0].r.k, "pkgPlaced");
  assert.equal(N.reps[0].r.ref, at.x + "," + at.y);
  assert.equal(N.reps[0].h, w.wireHash(), "not the wireHash after stepTick");
  assert.equal(N.outs.length, 0, "a report went out as an outcome");
  // the steward snaps for w.out and every SNAP_TICKS, never for a report
  if ((T + 1) % 10 !== 0) assert.equal(N.snaps, snaps0, "a report made the steward snap");
  N.tick();
  assert.equal(N.reps.length, 1, "a report was sent twice");
  loop.stop();
});

// ---- 3. page / relay ----
test("page refuses to stamp a relay-only kind", () => {
  for (const k of KINDS) assert.equal(relayOnly({ k }), true, k + " is not relay-only on the page");
  assert.equal(relayOnly({ k: "bomb" }), false);
  const net = createRelayNet({ url: "ws://127.0.0.1:1/room", id: "rp-x", rulesHex: "00000000",
                               WebSocket: class { constructor(){ this.readyState = 0; } } });
  assert.equal(net.sendCmd({ k: "give", seat: 0, bombs: 1, rescue: 0 }), false);
  assert.equal(net.sendCmd({ k: "portalIn", x: 0, y: 0, how: "transit" }), false);
  assert.equal(net.sendCmdAs(0, { k: "give", seat: 0, bombs: 1, rescue: 0 }, 1), false);
});

test("relay and page lists match", () => {
  assert.deepEqual([...RELAY_ONLY].sort(), [...KINDS].sort());
  assert.deepEqual([...LIMITS.RELAY_ONLY].sort(), [...RELAY_ONLY].sort());
});
