// render-three-city/fx/fx-watch.js — what just happened, read from two Views in a row (pure: no
// Three.js): the effects to start this frame. Cells, as the View has them.
//   blast  {x, y, cells}  a bomb went off: its cell and the cells its flames reached
//   zap    {x, y, ci}     a ghost was eaten (ci: its colour index) where it was hit: its last place
//                         before (an eaten ghost is sent home the same tick)
//   appear {x, y, id}     a hero came onto the streets (out of its portal, or back)
//   leave  {x, y, id}     a hero is gone from them (caught, or left): its last place there
//   jump   {x0, y0, x1, y1, id}  a hero jumped (from, to)
// trailed(view): the heroes that leave a speed trail when they move (every living one: owner
// 2026-12-12 "always when you move"); powered(view): the heroes in power time (the electric aura).
const key = (p) => `${p.x},${p.y}`;
const arts = (view) => (view.plugins && view.plugins.artifacts) || null;
// the heroes on the streets: alive, not out by the exit, not waiting inside a portal
const onStreets = (view) => {
  const inside = new Set(view.plugins?.gates?.ships ?? []);
  return new Map((view.heroes ?? []).filter((h) => h.alive && !h.done && !inside.has(h.id)).map((h) => [h.id, { x: h.x, y: h.y }]));
};

export class FxWatch {
  /** @param {number} [gapTicks]  two Views farther apart than this tell nothing (another maze, a page back from sleep) */
  constructor(gapTicks = Infinity) { this.gapTicks = gapTicks; this.tick = 0; this.bombs = new Map(); this.flames = new Set(); this.eaten = new Map(); this.at = new Map(); this.ships = new Map(); this.attempt = null; this.jumps = new Set(); this.primed = false; }

  /** @returns {Array<Object>} this frame's new events (none on the first View, or after a gap: nothing "just" happened) */
  step(view) {
    const out = [], a = arts(view), bombs = new Map((a?.bombs ?? []).map((b) => [key(b), b]));
    const flames = new Set((a?.flames ?? []).map(key)), first = !this.primed || Math.abs((view.tick ?? 0) - this.tick) > this.gapTicks;
    this.tick = view.tick ?? 0;
    const attempt = view.conquest?.attempt ?? null, anew = attempt !== this.attempt;   // a new attempt: the guards go back inside, nobody ate them
    this.attempt = attempt;
    for (const [k, b] of this.bombs) if (!bombs.has(k) && flames.has(k)) out.push({ kind: "blast", x: b.x, y: b.y, cells: this.#arms(b, a.flames) });
    for (const g of view.ghosts ?? []) {
      const hit = this.at.get(g.ci) ?? g;
      if (g.eaten && !anew && this.eaten.get(g.ci) === false) out.push({ kind: "zap", x: hit.x, y: hit.y, ci: g.ci });
      this.eaten.set(g.ci, !!g.eaten);
      if (!g.eaten) this.at.set(g.ci, { x: g.x, y: g.y });
    }
    const ships = onStreets(view);
    for (const [id, at] of this.ships) if (!ships.has(id)) out.push({ kind: "leave", ...at, id });
    for (const [id, at] of ships) if (!this.ships.has(id)) out.push({ kind: "appear", ...at, id });
    this.ships = ships;
    const jumps = new Set();
    for (const j of a?.jumps ?? []) {
      const k = `${j.id}:${j.tick}`;
      if (!this.jumps.has(k)) out.push({ kind: "jump", x0: j.x0, y0: j.y0, x1: j.x1, y1: j.y1, id: j.id });
      jumps.add(k);
    }
    this.jumps = jumps;
    this.bombs = bombs; this.flames = flames; this.primed = true;
    return first ? [] : out;
  }

  // the flame cells in a bomb's own row and column (its cross)
  #arms(b, flames) { return flames.filter((f) => f.x === b.x || f.y === b.y).map((f) => ({ x: f.x, y: f.y })); }

  /** The living heroes (each leaves a speed trail while it moves). */
  trailed(view) { return (view.heroes ?? []).filter((h) => h.alive).map((h) => h.id); }

  /** The heroes on a speed boost or dash (the View's artifacts entry) or in power time (faster too):
   *  their trails grow (owner 2026-12-12). */
  boosted(view) { return [...new Set([...(arts(view)?.fast ?? []), ...this.powered(view)])]; }

  /** The living heroes in power time. */
  powered(view) { return (view.heroes ?? []).filter((h) => h.alive && h.pow > 0).map((h) => h.id); }
}
