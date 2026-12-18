// src/app/seen-track.js — where my hero was DRAWN (owner 2026-12-18: the
// turn where the player saw the hero). The drawing runs behind the world
// (smooth.js), so the hero on the screen is not the world's hero. This
// keeps my hero's last few ticks ({x, y, h} in mc, by the world's tick
// after each step) and answers where it stood at the drawing's clock (a
// fractional tick): between two kept ticks on one heading, on the way; else
// at the older one. Client-local and read only by the press (seen-cell.js):
// the world never sees it.
const KEEP = 24;                      // ticks kept: maxLag (5) + D (3) + room

export function createSeenTrack(){
  let rows = [];                      // [{t, x, y, h}] oldest first
  /** the world after a step: my hero's place at tick w.tick */
  function note(t, h){
    if (!h) return;
    if (rows.length && rows[rows.length - 1].t >= t) rows = [];   // back in time: a new world
    rows.push({ t, x: h.x, y: h.y, h: h.h });
    if (rows.length > KEEP) rows.shift();
  }
  /** at: the drawn tick (fractional) -> {x, y, h} or null (unknown) */
  function at(clock){
    if (!rows.length || !Number.isFinite(clock)) return null;
    let i = rows.length - 1;
    while (i > 0 && rows[i].t > clock) i--;
    const a = rows[i], b = rows[i + 1];
    if (a.t > clock) return { x: a.x, y: a.y, h: a.h };
    if (!b || b.h !== a.h || b.t !== a.t + 1) return { x: a.x, y: a.y, h: a.h };
    const k = clock - a.t;
    return { x: Math.round(a.x + (b.x - a.x) * k), y: Math.round(a.y + (b.y - a.y) * k), h: a.h };
  }
  const reset = () => { rows = []; };
  return { note, at, reset };
}
