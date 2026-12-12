// artifacts/view.js — what the player sees of the artifacts (artifacts spec
// 2026-11-22 §6.10, plan Task 11): the View's entry (viewData) and the
// bombs' canvas drawing (draw2d).
//
// viewData(w, heroId) -> plain data, null without the layer:
//   pack     my slots [{type, icon, count, left, full, hp, on}]: icon the
//            catalog row's; left the current piece's ticks (null: not
//            timed), full the row's durTicks (null: not timed); hp the
//            shield's points (null: not a shield); on the current piece was
//            turned on (pack.js; a timed slot runs only when on);
//   sel      the selected slot, clamped (0 for an empty pack);
//   hp, hpMax  my hero's hp and the numbers row HERO_HP_MAX;
//   floor    the piles [{x, y, sprite, bait?}] (cells, the row's sprite;
//            bait:true on the maze's bait for the owner seat or a viewer
//            with no hero seat, never for a foreign hero);
//   shielded the ids of alive heroes whose selected slot absorbs and is on
//            (a halo);
//   fast     the ids of alive heroes running faster than the base pace (a
//            speed slot on, or a dash; effects.js pacePct): the 3D speed trail;
//   jumps    the recent jumps [{id, x0, y0, x1, y1, tick}] (cells: from,
//            to; tick: the one it happened in), from w.artFx, the jump's
//            view note (effects.js), which is in no hash and no serialize:
//            a note older than CATALOG.view.jumpKeepTicks is gone (the
//            renderer draws each id:tick once);
//   bombs [{x, y, fuse}], flames [{x, y}].
// It only reads the world (no entry is created, no rnd): one peer's view
// moves no checksum. heroId: the View's seat (buildView passes it); null or
// a seat with no hero (a watcher) sees no pack: [], sel 0, hp 0.
//
// draw2d(ctx, view, theme): the bombs (filled circles) and the flames (a
// cross of two bars); the floor piles, the halos and the jump arcs are the
// renderer's (render-canvas2d/draw.js, the skin's drawings). It reads only
// the view object, never the world, NET or globals, and touches no DOM at
// import time. theme {cell, bomb?, flame?}; ctx is in world space, cell
// centres at cell * x/y.
import { CATALOG } from "./catalog.js";
import { artOf } from "./layer.js";
import { clampSel } from "./pack.js";
import { keptJumps, pacePct, BASE_PCT } from "./effects.js";
import { keyXY } from "../../core/machine/util.js";

const own = Object.prototype.hasOwnProperty;
const NO_SLOTS = Object.freeze([]);
// a pile not yet typed (spawn.js adds the bare key; floor.js completes it in
// the same call) is drawn as the skin's fallback
const NO_ROW = Object.freeze({ sprite: "" });

const xy = (k) => { const [x, y] = keyXY(k); return { x, y }; };
const rowOf = (type) => CATALOG.types[type] ?? NO_ROW;
const fullOf = (row) => (own.call(row, "durTicks") ? row.durTicks : null);
const slotView = (s) => ({ type: s.type, icon: rowOf(s.type).icon, count: s.count, left: s.left,
                           full: fullOf(rowOf(s.type)), hp: s.hp, on: s.on === true });
// the floor entry's bait mark: the owner seat and a viewer with no hero (a
// commander or watcher) see the bait; a foreign hero does not
const BAIT_SEEN = { true: () => ({ bait: true }), false: () => ({}) };
const seesBait = (w, h, heroId) => h === null || heroId === w.ownerSeat;
const slotsOf = (s, h) => (h ? s.pack[h.id] ?? NO_SLOTS : NO_SLOTS);

// the selected slot absorbs hits (its row has blocks) and is on: a halo
function absorbs(s, h){
  const p = slotsOf(s, h);
  const slot = p[clampSel(p, s.sel[h.id] ?? 0)];
  return p.length > 0 && slot.on === true && own.call(rowOf(slot.type), "blocks");
}
// the recent jumps (effects.js keptJumps), copies
const jumpsOf = (w) => keptJumps(w).map((j) => ({ ...j }));

function viewData(w, heroId){
  const s = artOf(w);
  if (!s) return null;
  const heroes = w.heroes || [];
  const h = heroes[heroId] ?? null;
  const p = slotsOf(s, h);
  return {
    pack: p.map(slotView),
    sel: h ? clampSel(p, s.sel[h.id] ?? 0) : 0,
    hp: h ? h.hp : 0,
    hpMax: w.numbers.HERO_HP_MAX,
    floor: s.floor.map((f) => ({ ...xy(f.key), sprite: rowOf(f.type).sprite,
                                ...BAIT_SEEN[f.bait === 1 && seesBait(w, h, heroId)]() })),
    shielded: heroes.filter((o) => o.alive && absorbs(s, o)).map((o) => o.id),
    fast: heroes.filter((o) => o.alive && pacePct(w, o) > BASE_PCT).map((o) => o.id),
    jumps: jumpsOf(w),
    bombs: s.bombs.map((b) => ({ ...xy(b.key), fuse: b.fuse })),
    flames: s.flames.map((f) => xy(f.key)),
  };
}

// sizes as fractions of theme.cell
const BOMB_R = 0.35;      // the bomb circle's radius
const FLAME_LEN = 1;      // a flame bar's length (one whole cell)
const FLAME_W = 0.4;      // a flame bar's thickness
const HALF = 0.5;
const FULL_TURN = Math.PI * 2;
// fallback colours when the theme has none
const BOMB_COLOR = "#1b1b1f";
const RIM_COLOR = "rgba(255,240,180,.45)";
const FUSE_COLOR = "#ffd94a";
const SPARK_COLOR = "#fff2b0";
const RIM_W = 0.08;       // the bomb's light rim, so it shows on a dark floor
const FUSE_END = 0.45;    // the fuse's tip, up and right of the centre
const SPARK_R = 0.12;     // the lit spark at the fuse's tip
const FLAME_COLOR = "rgba(255,150,40,.85)";

function cross(ctx, cx, cy, len, wid){
  ctx.fillRect(cx - len * HALF, cy - wid * HALF, len, wid);
  ctx.fillRect(cx - wid * HALF, cy - len * HALF, wid, len);
}

function draw2d(ctx, view, theme){
  if (!view) return;
  const CELL = theme.cell;
  ctx.fillStyle = theme.flame || FLAME_COLOR;
  for (const f of view.flames || []) cross(ctx, f.x * CELL, f.y * CELL, FLAME_LEN * CELL, FLAME_W * CELL);
  if (theme.standing) return;          // the 3D city stands the bombs up itself (render-three-city/props)
  for (const b of view.bombs || []) bomb(ctx, b.x * CELL, b.y * CELL, CELL, theme);
}

// a dark ball with a light rim and a lit fuse (owner 2026-11-28: "виждам я
// чак когато взрива се нарисува" — a bare dark disc vanished on the floor)
function bomb(ctx, cx, cy, CELL, theme){
  const r = BOMB_R * CELL, tx = cx + FUSE_END * CELL, ty = cy - FUSE_END * CELL;
  ctx.fillStyle = theme.bomb || BOMB_COLOR;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, FULL_TURN); ctx.fill();
  ctx.lineWidth = Math.max(1, RIM_W * CELL);
  ctx.strokeStyle = theme.bombRim || RIM_COLOR;
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, FULL_TURN); ctx.stroke();
  ctx.strokeStyle = theme.fuse || FUSE_COLOR;
  ctx.beginPath(); ctx.moveTo(cx + r * HALF, cy - r * HALF); ctx.lineTo(tx, ty); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.fillStyle = theme.spark || SPARK_COLOR;
  ctx.beginPath(); ctx.arc(tx, ty, SPARK_R * CELL, 0, FULL_TURN); ctx.fill();
}

export { viewData, draw2d };
