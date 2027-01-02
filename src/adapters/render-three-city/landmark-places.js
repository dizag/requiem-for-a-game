// render-three-city/landmark-places.js — which block each landmark stands on (owner 2027-01-02:
// "beside every flag one of these landmark buildings", and all of them in the city). Pure: no Three.js.
import { landmarkFit } from "./house-layout.js";
import { kindOf } from "./wall-rects.js";

/** The flags' cells of a View, in the maze's own order (the siege's towers in a world maze, else the plugin's). */
export const flagCells = (view) =>
  (view.siege?.towers ?? view.plugins?.towers?.towers ?? []).map(({ x, y }) => ({ x, y }));

/** How much of the size it asks for a landmark gets in a room {w, d} (1: all of it). */
export const shareIn = ({ size, sizeM, turns }, room) => landmarkFit(size, room, sizeM, turns).scale * Math.max(size.x, size.z) / sizeM;

// cells between a flag and the nearest cell of a block, straight (1: side by side)
const gap = (f, r) => Math.hypot(Math.max(r.x - f.x, 0, f.x - (r.x + r.w - 1)), Math.max(r.y - f.y, 0, f.y - (r.y + r.h - 1)));
const middle = (r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });
const area = ({ room }) => room.w * room.d;

/**
 * First those for a park (ground: "park"): each takes the free park that gives it the most of its size, and
 * of those the northmost — behind the maze for the camera, so a tall one hides no street. Then the flags: each takes the nearest free block within reachCells (the roomier of two as near), and
 * on it, the tightest block first, the first landmark of the list that fits. Then the others, the widest
 * first: each on a block that gives it the most of its size, and of those the one farthest from the
 * landmarks already placed, so they spread out. A landmark fits where it keeps at least minShare of its
 * size (its own minShare, if it has one); one that fits nowhere is left out.
 * @param {{x:number, y:number, w:number, h:number}[]} rects wallRects
 * @param {{cols:number, rows:number, flags:{x:number, y:number}[], landmarks:{size:{x:number, z:number}, sizeM:number, turns?:number, minShare?:number, ground?:string}[],
 *          roomOf:(r:Object) => {w:number, d:number}, reachCells:number, minShare:number}} o
 *        roomOf: the metres a block has for a landmark
 * @returns {Map<number, number>} block index -> landmark index
 */
export function landmarkPlaces(rects, { cols, rows, flags, landmarks, roomOf, reachCells, minShare }) {
  const sites = rects.map((r, i) => ({ r, i, room: roomOf(r) })), of = (kind) => sites.filter(({ r }) => kindOf(r, cols, rows) === kind);
  const blocks = of("block"), parks = of("park");
  const out = new Map(), left = new Set(landmarks.keys());
  const fits = (n, b) => shareIn(landmarks[n], b.room) >= (landmarks[n].minShare ?? minShare);
  const put = (b, n) => { out.set(b.i, n); left.delete(n); };

  for (const n of [...left].filter((k) => landmarks[k].ground === "park")) {
    const share = (b) => Math.round(shareIn(landmarks[n], b.room) * 100);
    const [best] = parks.filter((b) => !out.has(b.i) && fits(n, b)).sort((a, b) => share(b) - share(a) || a.r.y - b.r.y);
    if (best) put(best, n);
  }

  const beside = new Set();
  for (const f of flags) {
    const near = blocks.filter((b) => !beside.has(b) && gap(f, b.r) <= reachCells && [...left].some((n) => fits(n, b)))
      .sort((a, b) => gap(f, a.r) - gap(f, b.r) || area(b) - area(a));
    if (near.length) beside.add(near[0]);
  }
  for (const b of [...beside].sort((p, q) => area(p) - area(q))) {
    const n = [...left].find((k) => fits(k, b));
    if (n !== undefined) put(b, n);
  }

  const short = (n) => { const { size, sizeM } = landmarks[n]; return sizeM * Math.min(size.x, size.z) / Math.max(size.x, size.z); };
  const lonely = (b) => Math.min(Infinity, ...blocks.filter((o) => out.has(o.i)).map((o) => {
    const p = middle(b.r), q = middle(o.r); return Math.hypot(p.x - q.x, p.y - q.y); }));
  for (const n of [...left].sort((p, q) => short(q) - short(p))) {
    const free = blocks.filter((b) => !out.has(b.i) && fits(n, b)).map((b) => ({ b, far: lonely(b), share: Math.round(shareIn(landmarks[n], b.room) * 100) }));
    if (free.length) put(free.reduce((best, c) => (c.share - best.share || c.far - best.far) > 0 ? c : best).b, n);
  }
  return out;
}
