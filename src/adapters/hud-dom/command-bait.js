// src/adapters/hud-dom/command-bait.js — the AMBUSH order's bait, no DOM:
// which backpack item goes down as bait, and whether the tapped cell can
// take it. The relay message is Task 6's; this only decides.

const has = (s) => !!s && s.count > 0;

/** the bait item type: `last` while the pack still has it (count > 0), else
 *  the first slot with count > 0, else null. pack: the View's
 *  plugins.artifacts.pack ([{type, count, ...}]) */
function pickBait(pack, last){
  const slots = Array.isArray(pack) ? pack : [];
  if (last && has(slots.find(s => s.type === last))) return last;
  const first = slots.find(has);
  return first ? first.type : null;
}

/** true when a pile already lies on the cell (the artifacts floor, bait too) */
function pileAt(view, cell){
  const a = view && view.plugins && view.plugins.artifacts;
  const floor = a && Array.isArray(a.floor) ? a.floor : [];
  return floor.some(f => f.x === cell[0] && f.y === cell[1]);
}

// first rule that holds names why the bait cannot go down (null = it can)
const BLOCKS = [
  { key: "cmd.bait.none", when: (S, view, cell, pack) => pickBait(pack, S.baitType) === null },
  { key: "cmd.bait.busy", when: (S, view, cell) => pileAt(view, cell) },
  { key: null,            when: () => true },
];

/** null when the bait can go on the cell, else the lang key naming why */
function baitBlock(S, view, cell, pack){
  return BLOCKS.find(r => r.when(S, view, cell, pack)).key;
}

export { pickBait, pileAt, baitBlock };
