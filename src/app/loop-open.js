// src/app/loop-open.js — the loop's net session: open (welcome / bundle /
// the owned maze's snap), the room's rules, and runNet (the pump per frame).
import { SIEGE_SEATS } from "../plugins/siege/index.js";

const MISMATCH = "owned.snapMismatch";   // the banner key (src/lang)

// L: createLoop's context (S = its state); adds this part's functions to L
export function installOpen(L) {
  const { S, net, hooks, room, makeWorld, o } = L;
  // MY MAZE again: the welcome carries the relay's snap. Restore it, check
  // its wireHash against snap.hash, then rebase (the relay's catch-up does
  // restore + rebase too). A snap that does not fit -> a clean owned maze.
  // Siege Task 12: the owned world has SIEGE_SEATS seats (the relay's owned
  // room has N = SIEGE_SEATS too) and the ghost count of the conquest: the
  // relay puts it in worldOpts.ghosts; without it, the count of the 1-seat
  // conquest world of the same rules and seed (what the relay computes).
  function fromSnap(op){
    const r = L.ownedRules(op), snap = op.snap;
    let h = 0;
    try {
      const w = makeWorld(op.seed, SIEGE_SEATS, r);
      w.restore(snap.data);
      h = w.wireHash() >>> 0;
      if (h !== (snap.hash >>> 0)) throw new Error("hash " + h + " ≠ " + (snap.hash >>> 0));
      if (w.mode !== "owned") throw new Error("not owned");
      // the mismatch banner belongs to the session that hit it, not to the
      // maze: a snap taken under it (the clean maze sent to the relay)
      // carries it, and it would come back on every MY MAZE (owner
      // 2026-12-18). It is outside the wire hash, so clearing it is safe.
      if (w.msg === MISMATCH){ w.msg = ""; w.msgArgs = null; }
      S.restoredInfo = { ok: true, hash: h, dots: w.dots.size, tpl0: JSON.stringify(w.tpl[0] ?? null),
                       tpl: JSON.stringify(w.tpl) };
      w.rebase();
      S.restoredInfo.tick = w.tick;
      return w;
    } catch (e){
      const w = makeWorld(op.seed, SIEGE_SEATS, { ...r, mode: "conquest", owned: true });
      w.msg = MISMATCH; w.msgArgs = null;   // the banner: t(key)
      S.restoredInfo = { ok: false, hash: h, why: String((e && e.message) || e), tick: w.tick };
      return w;
    }
  }
  // the room is the authority on its rules (pac-net.js netRoomRules): the
  // welcome / bundle carries its worldOpts and plugin ids as envelopes
  // (net §6.8); they reach createWorld as they are. The requested ones only
  // go into the create.
  function roomRules(m){
    return { ...(m.worldOpts || {}), ...(m.plugins ? { plugins: m.plugins } : {}) };
  }
  function ownedRules(m){
    const r = L.roomRules(m);
    if (r.ghosts !== undefined) return r;
    const { owned, ...c } = r;
    return { ...r, ghosts: makeWorld(m.seed, 1, { ...c, mode: "conquest" }).cq.start.n0 };
  }
  function fromBundle(b){
    const w = makeWorld(b.seed, b.N, L.roomRules(b));
    if (b.mapId && w.mazeId() !== b.mapId)
      throw new Error("BROKEN RESUME: different map (room " + b.mapId + " ≠ yours " + w.mazeId() + ")");
    const r = o.replay(w, b);
    if (!r.ok) throw new Error(r.why);
    return w;
  }
  async function open(){
    net.onTick(L.onTick);
    net.onResume((b) => { S.world = L.fromBundle(b); L.steerReset(); L.reportWon(); });
    // net §6.2: I am the carrier of the commander's command
    if (net.onCarry) net.onCarry((req) => {
      const t = net.sendCmdAs(req.seat, req.c, req.id);
      if (typeof t === "number" && t > S.cmdHold) S.cmdHold = t;
      return t;
    });
    const op = await net.open(room.code, room.opts);
    const w = op.bundle ? L.fromBundle(op.bundle)
      : op.snap ? L.fromSnap(op) : makeWorld(op.seed, op.N, L.roomRules(op));
    if (!op.bundle && !op.snap) w.start();          // pac-net.js netInit
    S.world = w; L.steerReset(); S.seat = op.seat; S.opened = true; S.acc = 0;
    L.reportWon();
    // a snap that did not fit: the clean maze replaces it on the relay at
    // the next tick (if I am the steward), so the next MY MAZE does not get
    // the bad one again
    if (S.restoredInfo && !S.restoredInfo.ok) S.snapSoon = true;
    return op;
  }
  function runNet(ms){
    if (!S.opened || L.netDead()) return;
    if (hooks.hidden && hooks.hidden()) return;
    if (S.seat < 0 && S.world.cq && S.world.state === "ready") S.world.start();  // watcher: cqAutoStart
    // a won world stands still, unless a command of mine (own) waits for its
    // tick, or other seats are in it (Task 19: an attacker came in before the
    // owner's own — every live seat's codes carry the lock to that tick)
    if (!L.steps() && !(S.cmdHold >= net.status().exec) &&
        !(S.world.cq && S.world.state === "win" && net.status().stewardLive > 1)) return;
    L.poll();
    net.advance(ms);
  }
  Object.assign(L, { fromSnap, roomRules, ownedRules, fromBundle, open, runNet });
}
