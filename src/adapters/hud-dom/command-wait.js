// src/adapters/hud-dom/command-wait.js — owner 2026-12-09: a tap on the
// small plan shows at once that it was taken: a spinning ring on the cell,
// until the world shows the result. No DOM; it reads the frozen View only.
//   bait:  a placed bait, until it lies on the floor there (or the relay
//          refuses it: refused());
//   order: a POSITION / PATROL order, until the View shows the group's
//          orders changed;
//   clear: CLEAR (the bait taken back), until no bait lies on the floor.
// The waits live in a WaitBook (src/app/wait/wait-book.js, handed in by
// main.js), so a lost answer stops on its own after wait.maxMs.
import { orderInView } from "./command-orders.js";

const floorOf = (view) => {
  const a = view && view.plugins && view.plugins.artifacts;
  return a && Array.isArray(a.floor) ? a.floor : [];
};
const baitAt = (view, d) => floorOf(view).some(f => f.bait && f.x === d.x && f.y === d.y);
const anyBait = (view) => floorOf(view).some(f => f.bait);
const ordersOf = (view, ghosts) => JSON.stringify(ghosts.map(g => orderInView(view, g)));

// a wait's key -> the View shows its result
const SHOWN = {
  bait: (view, d) => baitAt(view, d),
  order: (view, d) => ordersOf(view, d.ghosts) !== d.was,
  clear: (view) => !anyBait(view),
};

// an intent the panel sends -> the wait it starts ([key, data]) or null
const ghostOf = (i) => (i.k === "cmd" && i.c && i.c.k === "tpl" ? i.c.ghost : null);

/**
 * @param {import("../../app/wait/wait-book.js").WaitBook} book
 */
function createPlanWait(book){
  return {
    /** a press or a tap sent these intents (at = the tapped cell, if any) */
    sent(out, view, at){
      const placed = out.find(i => i.k === "bait" && i.type);
      if (placed) book.start("bait", { x: placed.x, y: placed.y });
      if (out.some(i => i.k === "bait" && i.clear)) book.start("clear", null);
      const ghosts = out.map(ghostOf).filter(g => g !== null);
      if (ghosts.length && at)
        book.start("order", { x: at[0], y: at[1], ghosts, was: ordersOf(view, ghosts) });
    },
    /** the relay refused the bait */
    refused(){ book.end("bait"); },
    /** one View: the waits it shows end */
    seen(view){ book.endIf((d, k) => SHOWN[k](view, d)); },
    /** the CLEAR press still waits */
    clearing: () => book.has("clear"),
    /** the rings to draw: [{x, y, ms}] */
    rings: () => book.list().filter(e => e.data && Number.isInteger(e.data.x))
      .map(e => ({ x: e.data.x, y: e.data.y, ms: e.ms })),
    /** off this maze: nothing of it waits */
    forget(){ book.endIf(() => true); },
  };
}

const TURN = Math.PI * 2, ARC = 0.75;   // the ring: three quarters of a circle
/** the rings on the plan, turning once per spinMs; r: % of a cell (at least minPx) */
function drawRings(ctx, L, rings, color, { spinMs, ringPct, minPx }){
  if (!rings.length) return;
  const c = L.cell, r = Math.max(minPx, c * ringPct / 100);
  ctx.save();
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r / 3); ctx.lineCap = "round";
  for (const g of rings){
    const a = (g.ms % spinMs) / spinMs * TURN;
    ctx.beginPath();
    ctx.arc((g.x + 0.5) * c, (g.y + 0.5) * c, r, a, a + ARC * TURN);
    ctx.stroke();
  }
  ctx.restore();
}

export { createPlanWait, drawRings };
