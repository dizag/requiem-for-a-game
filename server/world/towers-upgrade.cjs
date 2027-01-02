// towers-upgrade.cjs — upgradeTowers: a snap saved before its map's flags
// moved, brought to today's map.
/* A map's flags (its T cells) are not in the terrain checksum, so a maze
   saved before they moved would open with its flags on the old cells. MOVED
   has, per map size, the pairs [old cell, new cell]. A flag and the dot that
   stood on its new cell change places, in every layer that names cells, so
   who holds which flag and what is eaten stay as they were. A snap whose
   flags are not on the old cells comes back as it is. Pure. */
"use strict";

// keys: x * 1000 + y (src/core/cells.js keyOf)
const MOVED = Object.freeze({
  "28x31": [[1005, 1003], [26005, 26003], [1022, 1027], [26022, 26027]],     // 2027-01-02: to the very corners
  "50x70": [[1001, 0], [48001, 49000], [1068, 69], [48068, 49069]],
});

// layer id -> the layer with each of its cells passed through `to`
const byKey = (list, to) => list.map((o) => ({ ...o, key: to(o.key) }));
const CELLS = Object.freeze({
  towers: (l, to) => ({ ...l, list: byKey(l.list, to) }),
  pickups: (l, to) => ({ ...l, dots: l.dots.map(to), en: l.en.map(to) }),
  artifacts: (l, to) => ({ ...l, floor: byKey(l.floor, to) }),
  siege: (l, to) => ({ ...l, dotBack: l.dotBack.map(([key, tick]) => [to(key), tick]) }),
  ownership: (l, to) => (l.cq?.start
    ? { ...l, cq: { ...l.cq, start: { ...l.cq.start, dots: l.cq.start.dots.map(to), en: l.cq.start.en.map(to) } } }
    : l),
});

const pairsOf = ({ terrain: t, towers }) => {
  const pairs = (t && MOVED[t.cols + "x" + t.rows]) || [];
  const at = new Set((towers?.list || []).map((o) => o.key));
  return pairs.length && pairs.every(([old]) => at.has(old)) ? pairs : [];
};

function upgradeTowers(layers) {
  const pairs = pairsOf(layers);
  if (!pairs.length) return layers;
  const swap = new Map(pairs.flatMap(([a, b]) => [[a, b], [b, a]]));
  const to = (key) => swap.get(key) ?? key;
  return Object.fromEntries(Object.entries(layers).map(([id, l]) => [id, l && CELLS[id] ? CELLS[id](l, to) : l]));
}

module.exports = { upgradeTowers, MOVED };
