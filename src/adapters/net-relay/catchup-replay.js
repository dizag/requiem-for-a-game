// src/adapters/net-relay/catchup-replay.js — replayBundle, the app's side
// of the catch-up: restore the snap and replay [T0, C) on the caller's world.
import { cqAutoStart, kindOf } from "./catchup-rules.js";

// replayBundle(w, b) -> {ok, steps} | {ok:false, why}: the app's side of
// the catch-up, moved from pac-net.js's resume branch. w is a world the
// caller made (createWorld({...worldOpts, plugins, seed, nHeroes:N}) of
// the room) — the core is never imported here. Map check BEFORE restore,
// restore(snap), then for t in [T0, C): conquest auto-start, the scene
// line tl (or the out pairs), the commands of t (seat order, then
// arrival — as buildBundle), stepTick(tail frame); the hs reference
// hashes are compared on equal ticks and a difference stops the replay.
export function replayBundle(w, b) {
  if (b.mapId && w.mazeId && w.mazeId() !== b.mapId)
    return { ok: false, why: "different map (room " + b.mapId + " ≠ yours " +
                             w.mazeId() + ")" };
  try {
    w.restore(b.snap);
    const refR = new Map((b.hs || []).map(r => [r[0], r]));
    const tlR = new Map();
    for (const e of (b.tl || [])) {
      let a = tlR.get(e[1]);
      if (!a) tlR.set(e[1], (a = []));
      a.push(e);
    }
    const cmdR = new Map();
    for (const e of (b.cmds || [])) {
      let a = cmdR.get(e[0]);
      if (!a) cmdR.set(e[0], (a = []));
      a.push(e);
    }
    let steps = 0;
    for (let t = b.T0; t < b.C; t++) {
      const f = new Array(b.N).fill(0);
      for (let s = 0; s < b.N; s++) {
        const row = (b.tail || [])[s] || [];
        const v = row[t - b.T0];
        if (v) f[s] = v | 0;
      }
      const evs = tlR.size ? tlR.get(t) : null;
      cqAutoStart(w);
      if (evs) for (const e of evs) w.applySys(e[0], { k: kindOf(e[2]) });
      else for (const pr of (b.out || []))
        if (pr[1] === t) w.applySys(pr[0], { k: "out" });
      const cl = cmdR.get(t);
      if (cl) for (const e of cl.slice().sort((x, y) => x[1] - y[1]))
        w.applyCmd(e[1], e[2]);
      w.stepTick(f);
      steps++;
      if (refR.has(t) && refR.get(t)[1] !== w.wireHash())
        return { ok: false, why: "stream difference @" + t };
    }
    return { ok: true, steps: steps };
  } catch (err) {
    return { ok: false, why: err.message };
  }
}
