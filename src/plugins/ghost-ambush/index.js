// ghost-ambush — AMBUSH (ghost types Task 4): a ghost template that lurks
// at a home cell and stalks intruders. In an owned maze the owner gives a
// ghost the template kind "ghost.ambush" through ghost-patrol's {k:"tpl"}
// command: {k:"tpl", ghost, kind:"ghost.ambush", home:[x,y]} (why "bad
// home": not an integer pair inside the maze, not open, or not in w.reach).
// Stored entry {kind, home, awakeUntil}: awakeUntil = -1 at make; the ghost
// is awake while awakeUntil > w.tick, else it lurks.
// Each decision of such a ghost (hook ghostTarget, at a cell center), with
// one BFS over the whole maze from the ghost's cell (ghost-patrol's
// nearestIntruder);
// the intruder (alive hero, id !== w.ownerSeat) at the smallest distance
// wins, ties -> lowest hero id, unreachable ones are ignored; N = w.numbers:
//   1. awake: the nearest intruder, however far -> its cell; none -> 4.
//   2. lurking, the nearest within N.AMBUSH_RANGE -> it springs:
//      awakeUntil = w.tick + N.AMBUSH_WAKE_TICKS, the answer is its cell.
//   3. lurking, the nearest within N.AMBUSH_SENSE -> its cell (it creeps).
//   4. else: on home -> -1 (stay this tick); elsewhere -> the home cell.
// When the wake ends the ghost lurks again where it is (and may spring at
// once if an intruder is within range).
// Speed  hook ghostSpeed: lurking with an intruder within N.AMBUSH_SENSE (it
// creeps) -> N.AMBUSH_CREEP ‰; awake, or lurking with no intruder sensed (at
// home or walking home) -> null (normal). Owner 2026-11-17: the walk home after
// a wake goes at normal speed (at CREEP it took up to ~2.5 min).
// Hidden hook ghostHidden: lurking (the View marks it lurk; hidden for all
// but the owner).
// Touch: dim gTpl "ambush" (ghost-patrol declares the dim; no row of its
// own — the general siege rows decide).
// No layer, no legacyHash: the only state, awakeUntil, rides in the entry.
// View (Task 5): viewData -> the home for the owner's panel (view.js).
// Pure: no DOM, no Math.random, no time. `view` names the adapter-side module.
import { key, nearestIntruder, reachableCell } from "../ghost-patrol/index.js";

const KIND = "ghost.ambush";
const isInt = Number.isInteger;

const entry = (w, g) => { const p = w.tpl[g.ci]; return p && p.kind === KIND ? p : null; };
const awake = (w, p) => p.awakeUntil > w.tick;

// the command's own check (shared with valid): the home cell
function check(w, c){
  const h = c.home;
  if (!Array.isArray(h) || h.length !== 2 || !isInt(h[0]) || !isInt(h[1]) ||
      h[0] < 0 || h[0] >= w.COLS || h[1] < 0 || h[1] >= w.ROWS || !reachableCell(w, h[0], h[1]))
    return "bad home";
  return null;
}

// stored params from a snapshot: the home check plus awakeUntil >= -1
function valid(w, p){
  if (p.kind !== KIND) return "bad kind";
  const why = check(w, p);
  if (why) return why;
  if (!isInt(p.awakeUntil) || p.awakeUntil < -1) return "bad awakeUntil";
  return null;
}

function make(c){
  return { kind: KIND, home: c.home.slice(), awakeUntil: -1 };
}

// the decision steps 1..4 above as ordered [test, act] rows; the first row
// whose test holds answers. c = {w, p, gx, gy, n: nearestIntruder | null,
// at: n's cell key, awake: awake at the start of this decision}
const STEPS = [
  // 1. awake: the nearest intruder, however far (none -> the home rows)
  [c => c.awake && c.n, c => c.at],
  // 2. strike: lurking, the nearest within AMBUSH_RANGE -> it springs
  [c => !c.awake && c.n && c.n.d <= c.w.numbers.AMBUSH_RANGE,
   c => { c.p.awakeUntil = c.w.tick + c.w.numbers.AMBUSH_WAKE_TICKS; return c.at; }],
  // 3. creep: lurking, the nearest within AMBUSH_SENSE
  [c => !c.awake && c.n && c.n.d <= c.w.numbers.AMBUSH_SENSE, c => c.at],
  // 4. home: on it -> -1 (stay this tick); elsewhere -> the home cell
  [c => c.p.home[0] === c.gx && c.p.home[1] === c.gy, () => -1],
  [() => true, c => key(c.p.home[0], c.p.home[1])],
];

function ghostTarget(w, g){
  const p = entry(w, g);
  if (!p) return null;
  const gx = Math.round(g.x / 1000), gy = Math.round(g.y / 1000);
  const n = nearestIntruder(w, gx, gy, Infinity);
  const c = { w, p, gx, gy, n, awake: awake(w, p),
              at: n && key(Math.round(n.h.x / 1000), Math.round(n.h.y / 1000)) };
  return STEPS.find(([test]) => test(c))[1](c);
}

function ghostSpeed(w, g){
  const p = entry(w, g);
  if (!p) return null;
  if (awake(w, p)) return null;
  const gx = Math.round(g.x / 1000), gy = Math.round(g.y / 1000);
  return nearestIntruder(w, gx, gy, w.numbers.AMBUSH_SENSE) ? w.numbers.AMBUSH_CREEP : null;
}

function ghostHidden(w, g){
  const p = entry(w, g);
  return !!p && !awake(w, p);
}

// ghost types Task 5: the plugin's entry in the View (src/core/view.js), as
// ghost-patrol's: the ghosts with an ambush template, their home and colour
// index; show = the owner's command panel is open (extras.panelOpen), and
// view.js marks the homes only then. No ambush ghost -> no entry (null).
function viewData(w, extras){
  const ghosts = [];
  const tpl = w.tpl || [];
  for (let i = 0; i < tpl.length; i++){
    const p = tpl[i];
    if (!p || p.kind !== KIND) continue;
    ghosts.push({ ghost: i, ci: i, home: p.home.slice() });   // tpl key = g.ci
  }
  if (!ghosts.length) return null;
  return { show: !!(extras && extras.panelOpen), ghosts };
}

const template = {
  kind: KIND, check, make, valid,
  gTpl: () => "ambush",
};

export default {
  id: "ghost-ambush", version: 1,
  dims: [],
  layers: [],
  kinds: [],
  rules: [],
  actions: {},
  templates: [template],
  hooks: { ghostTarget, ghostSpeed, ghostHidden },
  // adapter side only: `await import(plugin.view)`; the core never loads it
  view: new URL("./view.js", import.meta.url).href,
  viewData,
};

export { KIND };
