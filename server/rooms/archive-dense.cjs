// archive-dense.cjs — is a seat's input archive whole enough for a late
// joiner's catch-up? The cheap mirror of net-catchup.js buildBundle step 1
// (archive completeness), so /rooms and the lobby say "join" exactly when
// the catch-up would not refuse. Owner 2026-11-28: "само едно от децата
// може да влезе в лабиринта не и аз" — the old check wanted every archive
// dense from tick 0, but a late taker's archive starts at its BACK tick
// (its empty window is in r.vac), so the room was listed as stalled.
"use strict";

// the spans where input is expected: the complement of the vac windows
function segsAt(list, end) {
  if (!list || !list.length) return [[0, end]];
  const segs = []; let p = 0;
  for (const sp of list) {
    if (sp[0] > p) segs.push([p, sp[0]]);
    if (sp[1] === null) { p = Infinity; break; }
    if (sp[1] > p) p = sp[1];
  }
  if (p !== Infinity && p < end) segs.push([p, end]);
  return segs;
}

// every tick of every segment, up to the archive's last key, is recorded
function denseIn(a, segs) {
  const keys = Array.from(a.keys()).sort((x, y) => x - y);
  for (const seg of segs) {
    let c = seg[0];
    for (const k of keys) {
      if (k < c) continue;
      if (k >= seg[1]) break;
      if (k === c) c++;
      else return false;
    }
  }
  return true;
}

const baseOf = (r) => (r.base !== undefined && r.base !== null &&
  Number.isInteger(r.baseAt) && r.baseAt > 0 ? r.baseAt : 0);

// seatOk(r, s) -> true when seat s cannot make the catch-up refuse
function seatOk(r, s) {
  const list = r.vac && r.vac.get(s);
  const hasV = !!(list && list.length);
  const open = hasV && list[list.length - 1][1] === null;
  if (open) return true;                        // in its window now: the rule's 0
  const a = r.arch && r.arch.get(s);
  if (!a || a.size === 0) {
    const baseAt = baseOf(r);
    if (hasV && baseAt > 0 && list[list.length - 1][1] === baseAt) return true;
    return !hasV && !!a;                        // hand-built room: empty but recorded
  }
  return denseIn(a, segsAt(hasV ? list : null, Infinity));
}

module.exports = { seatOk, segsAt };
