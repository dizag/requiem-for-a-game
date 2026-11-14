/* _v9-work/test-conquest-replay.js — Phase A, Task 6: every replay of a
   conquest stream crosses a failed attempt the way the live page does.

   The live page (pac-net.js runNet) steps "play" and "cool"; at coolUntil
   the core resets itself to "ready" and spends no ticks there; the start
   key then calls w.start() at that same tick (netStartAttempt). The stream
   is therefore just code-per-tick with no trace of the wait. The replays
   (net-catchup.js buildBundle: snapshot replay + reference replay;
   createWatcher.stepReady) must start a conquest world they find in
   "ready" before the next frame, or they freeze in "ready" and every hash
   after the reset is wrong (resume = BROKEN RESUME).

   Seed 19 dies to a ghost NATURALLY with the input below (no injection —
   an injected death is not in the stream and no replay could see it).
   R1 the live run fails, waits in "ready", starts attempt 2, plays on.
   R2 buildBundle with T0 before the reset: ok, every hs row = live hash.
   R3 buildBundle with T0 after the reset (snapshot in attempt 2): ok, hs = live.
   R4 createWatcher from bundle R2 replays the tail and lands on the live hash.
   R5 the same replays in classic stay as before (no cq, no auto start).
   Run (cwd = project): node _v9-work/test-conquest-replay.js */
"use strict";
const Core = require("../pacman-core.js");
const Catchup = require("../net-catchup.js");
let fails = 0;
function check(ok, label, detail) {
  console.log((ok ? "PASS  " : "FAIL  ") + label +
              (detail !== undefined ? "  [" + String(detail).slice(0, 300) + "]" : ""));
  if (!ok) fails++;
}

const SEED = 19, COOL = 40, END = 900;
const code = (t) => (t % 37 === 0 ? 1 + (t % 2) : 0);

function liveRun(mode) {
  const opts = { seed: SEED };
  if (mode) { opts.mode = mode; opts.coolTicks = COOL; }
  const w = Core.createWorld(opts);
  w.start();
  const arch = new Map(), hash = new Map();
  let coolAt = -1, readyAt = -1, waitFrames = 0;
  while (w.tick < END && (w.state === "play" || w.state === "cool" ||
                          (w.cq && w.state === "ready"))) {
    if (w.state === "ready") {           // the page waits for the start key:
      if (readyAt < 0) readyAt = w.tick; // wall time passes, ticks do not
      if (++waitFrames < 50) continue;
      w.start();
    }
    const T = w.tick;
    arch.set(T, code(T));
    w.stepTick([code(T)]);
    hash.set(T, w.tickHash());
    if (w.state === "cool" && coolAt < 0) coolAt = w.tick;
  }
  return { w, arch, hash, coolAt, readyAt };
}

function bundle(live, mode, window) {
  const room = { seed: SEED, N: 1, arch: new Map([[0, live.arch]]) };
  const o = { window: window, minTail: 50, hsEvery: 5 };
  if (mode) { o.mode = mode; o.coolTicks = COOL; }
  return Catchup.buildBundle(room, Core, o);
}
function hsAgree(b, live) {
  const bad = (b.msg.hs || []).filter((r) => live.hash.get(r[0]) !== r[1]);
  return { n: (b.msg.hs || []).length, bad: bad.length, first: bad[0] };
}

// ---- R1 ----
const L = liveRun("conquest");
check(L.coolAt > 0 && L.readyAt === L.coolAt + COOL - 1,
      "R1a live run: a natural ghost death -> cool -> ready", L.coolAt + " -> " + L.readyAt);
check(L.w.cq.attempt === 2 && L.w.tick === END && L.w.state === "play",
      "R1b attempt 2 runs on to tick " + END,
      L.w.state + " att " + L.w.cq.attempt + " tick " + L.w.tick);

// ---- R2: T0 before the reset (the snapshot replay is short, the tail crosses) ----
const C = END;
const b2 = bundle(L, "conquest", C - (L.coolAt - 30));
check(b2.ok && b2.T0 < L.coolAt, "R2a bundle ok, T0 before the failed attempt",
      b2.ok ? "T0 " + b2.T0 + " C " + b2.C : b2.why);
if (b2.ok) {
  const a = hsAgree(b2, L);
  check(a.n > 50 && a.bad === 0 && b2.msg.hs[b2.msg.hs.length - 1][0] > L.readyAt,
        "R2b reference replay across the reset = live hashes",
        a.n + " rows, " + a.bad + " bad " + JSON.stringify(a.first || ""));
}

// ---- R3: T0 after the reset (snapshot replay crosses it) ----
const b3 = bundle(L, "conquest", C - (L.readyAt + 60));
check(b3.ok && b3.T0 > L.readyAt, "R3a bundle ok, T0 inside attempt 2",
      b3.ok ? "T0 " + b3.T0 : b3.why);
if (b3.ok) {
  const sw = Core.createWorld({ seed: SEED, mode: "conquest", coolTicks: COOL });
  sw.restore(b3.msg.snap);
  check(sw.cq.attempt === 2 && sw.state === "play" &&
        sw.tickHash() === L.hash.get(b3.T0 - 1),
        "R3b snapshot at T0 = live world (attempt 2, play, same hash)",
        sw.state + " att " + sw.cq.attempt);
  const a = hsAgree(b3, L);
  check(a.n > 10 && a.bad === 0, "R3c hs after T0 = live hashes", a.n + "/" + a.bad);
}

// ---- R4: the watcher (late join / resume replay) ----
if (b2.ok) {
  const m = b2.msg;
  const wt = Catchup.createWatcher({ PacCore: Core, seed: m.seed, N: m.N,
    mapId: m.mapId, mode: m.mode, coolTicks: m.coolTicks, T0: m.T0, C: m.C,
    snap: m.snap, tail: m.tail, out: m.out, tl: m.tl, hs: m.hs, cap: 5000 });
  wt.stepReady(5000);
  check(!wt.desync && wt.w.tick === C && wt.w.tickHash() === L.hash.get(C - 1),
        "R4 watcher replays the tail across the reset onto the live hash",
        (wt.desync || "") + " tick " + wt.w.tick + " att " + (wt.w.cq && wt.w.cq.attempt));
}

// ---- R5: classic is untouched ----
const K = liveRun(null);
const b5 = bundle(K, null, 300);
check(b5.ok && !b5.msg.mode && hsAgree(b5, K).bad === 0,
      "R5 classic bundle unchanged (no mode, hs = live)", b5.ok ? "" : b5.why);

console.log("=".repeat(60));
console.log(fails ? "RED: " + fails : "ALL GREEN: conquest replays cross a failed attempt");
process.exit(fails ? 1 : 0);
