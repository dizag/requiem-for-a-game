// src/app/mission/model.js — economy Task 15: the delivery window's state,
// as plain data. Pure: no DOM, no socket; the time comes from o.now().
// The relay sends a mission's messages to its taker only
// (server/mission/mission-carry.cjs):
//   taken  {t:"mission", id, dest:{x, y, label}, reward, left (ms)}
//   paid   {t:"mission", id, paid: reward}
//   gone   {t:"mission", id, gone:true}
// apply(msg) -> the state {id, label, dest, reward, endsAt, paid?, gone?} (null:
// no window); the time counts down locally from `left` (endsAt = now +
// left). A paid or gone for another mission than the one shown changes
// nothing (a paid with none shown still says what was paid).
// leftAt(now) -> {min, sec}, never below 0:00; panel(now, here): what the
// view shows, as lang keys ({key, args}), never text; the label line only
// when the square has one, the way line from here (way.js) — or, for a
// player who may not pass a portal yet (canLeave false: no maze of its own),
// "take a maze first". close(): no window.

import { wayTo } from "./way.js";

const SECOND_MS = 1000;
const MINUTE_S = 60;
const PAD = 2;   // the seconds always show two digits (2:05)

const num = (v) => (Number.isFinite(v) ? v : 0);
const isMission = (m) => !!m && m.t === "mission" && typeof m.id === "string";
const sameOrNone = (s, m) => !s || s.id === m.id;

// a mission message's kind: the first whose test holds
const KINDS = [
  ["paid", (m) => Number.isFinite(m.paid)],
  ["gone", (m) => m.gone === true],
  ["taken", (m) => !!m.dest && typeof m.dest === "object"],
];
const kindOf = (m) => (KINDS.find(([, ok]) => ok(m)) || ["none"])[0];

// the new state, by kind (s = the state now, null = none)
const APPLY = {
  taken: (s, m, now) => ({ id: m.id, label: String(m.dest.label ?? ""), dest: { x: m.dest.x, y: m.dest.y },
                           reward: num(m.reward), endsAt: now + Math.max(0, num(m.left)) }),
  paid: (s, m, now) => (sameOrNone(s, m)
    ? { ...(s || { id: m.id, label: "", reward: m.paid, endsAt: now }), paid: m.paid } : s),
  gone: (s, m) => (s && s.id === m.id ? { ...s, gone: true } : s),
  none: (s) => s,
};

// the way line by "I may pass a portal" (owner 2026-12-06: without a maze of
// my own every exit is closed — the guide would lead nowhere)
const WAY = {
  true:  (here, dest) => wayTo(here, dest),
  false: () => ({ key: "mission.needMaze" }),
};
// what the window shows, by the state's phase
const CLOSED = Object.freeze({ open: false, to: null, way: null, reward: null, left: null, note: null });
const PANEL = {
  none: () => CLOSED,
  paid: (s) => ({ ...CLOSED, open: true, note: { key: "mission.paid", args: { reward: s.paid } } }),
  gone: () => ({ ...CLOSED, open: true, note: { key: "mission.gone" } }),
  carry: (s, left, here, canLeave) => ({ open: true, note: null,
    to: s.label ? { key: "mission.to", args: { label: s.label } } : null,
    way: WAY[canLeave](here, s.dest),
    reward: { key: "mission.reward", args: { reward: s.reward } },
    left: { key: "mission.left", args: { min: left.min, sec: String(left.sec).padStart(PAD, "0") } } }),
};
// the state's phase: the first whose test holds
const PHASES = [
  ["none", (s) => !s],
  ["paid", (s) => s.paid !== undefined],
  ["gone", (s) => s.gone === true],
  ["carry", () => true],
];
const phaseOf = (s) => PHASES.find(([, ok]) => ok(s))[0];

export class MissionModel {
  #now; #s = null;

  constructor({ now }){ this.#now = now; }

  get state(){ return this.#s; }

  // "carry" (counting down), "paid", "gone" or "none"
  get phase(){ return phaseOf(this.#s); }

  // the square the carried package goes to {x, y}; null unless carrying
  get dest(){ return this.phase === "carry" ? this.#s.dest : null; }

  apply(m){
    if (!isMission(m)) return this.#s;
    this.#s = APPLY[kindOf(m)](this.#s, m, this.#now());
    return this.#s;
  }

  close(){ this.#s = null; }

  leftAt(now){
    const s = this.#s;
    const secs = Math.ceil(Math.max(0, (s ? s.endsAt : 0) - now) / SECOND_MS);
    return { min: Math.floor(secs / MINUTE_S), sec: secs % MINUTE_S };
  }

  // here: my square now {x, y} or null (the way line is said from it)
  panel(now, here = null, canLeave = true){
    const s = this.#s;
    return PANEL[phaseOf(s)](s, this.leftAt(now), here, !!canLeave);
  }
}
