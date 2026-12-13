// ghost-spread.test.mjs — the ghosts keep apart (owner 2026-12-08, plugin
// src/plugins/ghost-spread): the one right behind another is slower and
// never stops, a ghost's way to a far cell is its own (never back through
// its own cell, an exit another ghost just took costs a detour), a free ghost
// behind another turns aside, and POSITION gives four ghosts four cells.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("weave");
const { DEFAULTS } = await import("../src/config/numbers.js");
const { taken, trailing, exitsOf } = await import("../src/plugins/ghost-spread/crowd.js");
const { stepTo } = await import("../src/plugins/ghost-spread/route.js");
const { aside } = await import("../src/plugins/ghost-spread/index.js");
const { spreadCells, cellFor } = await import("../src/plugins/ghost-position/index.js");

const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const N = 0, E = 1, S = 2, W = 3;
const key = (x, y) => x * 1000 + y;
const xyOf = k => [(k / 1000) | 0, k % 1000];
const cellOf = m => [Math.round(m.x / 1000), Math.round(m.y / 1000)];
const reachable = (w, x, y) => w.cell(x, y) && w.reach.has(y * w.COLS + x);
const opens = (w, x, y) => DIRS.flatMap(([dx, dy], d) => (w.cell(x + dx, y + dy) ? [d] : []));
const calm = (w, x, y) => x > 6 && y > 6 && x < w.COLS - 7 && y < w.ROWS - 7;

function ownedWorld(seed = 3){
  const w = Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: 2, ghosts: 4 });
  assert.equal(w.mode, "owned");
  w.energ.clear();
  return w;
}
function bfs(w, sx, sy, wall = -1){
  const d = new Map([[key(sx, sy), 0]]);
  let fr = [[sx, sy]];
  for (let s = 1; fr.length; s++){
    const nx = [];
    for (const [x, y] of fr)
      for (const [dx, dy] of DIRS){
        const k = key(x + dx, y + dy);
        if (k !== wall && !d.has(k) && w.cell(x + dx, y + dy)){ d.set(k, s); nx.push([x + dx, y + dy]); }
      }
    fr = nx;
  }
  return d;
}
const cells = w => { const out = [];
  for (let y = 0; y < w.ROWS; y++) for (let x = 0; x < w.COLS; x++) if (reachable(w, x, y) && calm(w, x, y)) out.push([x, y]);
  return out; };
// a north-south corridor cell with `run` open cells in a row to the south
const corridor = (w, run) => cells(w).find(([x, y]) => String(opens(w, x, y)) === "0,2" && y > 44 &&
  Array.from({ length: run }, (_, i) => w.cell(x, y + i + 1)).every(Boolean));
// a crossing with all four ways open, far from the nest
const crossing = w => cells(w).find(([x, y]) => opens(w, x, y).length === 4 && y > 44);
// the other ghosts out of the way: far off, heading nowhere near
function clear(w, ...keep){
  w.ghosts.forEach((g, i) => { if (!keep.includes(i)) w.ghostSet(i, 9 + 4 * i, 9, W, 0); });
}

test("taken / trailing: the ghost right behind another one, same lane and heading", () => {
  const w = ownedWorld(), [x, y] = corridor(w, 6);
  clear(w, 0, 1);
  w.ghostSet(0, x, y + 2, S, 0); w.ghostSet(1, x, y, S, 0);
  assert.ok(trailing(w, w.ghosts[1]), "two cells behind = within SPREAD_GAP");
  assert.ok(!trailing(w, w.ghosts[0]), "the one in front does not trail");
  w.ghostSet(0, x, y + DEFAULTS.SPREAD_GAP + 1, S, 0);
  assert.ok(!trailing(w, w.ghosts[1]), "farther than SPREAD_GAP");
  assert.ok(taken(w, w.ghosts[1], S, DEFAULTS.SPREAD_SIGHT), "still seen as taken");
  w.ghostSet(0, x, y + 2, N, 0);
  assert.ok(!taken(w, w.ghosts[1], S, DEFAULTS.SPREAD_SIGHT), "coming the other way is not in front");
});

test("two ghosts on one spot: the lower colour index leads, only the other trails", () => {
  const w = ownedWorld(), [x, y] = corridor(w, 6);
  clear(w, 2, 3);
  w.ghostSet(2, x, y, S, 0); w.ghostSet(3, x, y, S, 0);
  assert.ok(!trailing(w, w.ghosts[2]));
  assert.ok(trailing(w, w.ghosts[3]));
});

test("a stacked pair comes apart and the one behind never stops", () => {
  const w = ownedWorld(), [x, y] = corridor(w, 6);
  const intr = w.heroes.find(h => h.id !== w.ownerSeat);
  clear(w, 0, 1);
  w.ghostSet(0, x, y, S, 0); w.ghostSet(1, x, y, S, 0);
  const far = cells(w).filter(([cx, cy]) => Math.abs(cx - x) + Math.abs(cy - y) > 30)[0];
  w.setPos(intr.id, ...far, opens(w, ...far)[0]);
  const own = w.heroes[w.ownerSeat];
  for (let t = 0; t < 30; t++){
    const [ox, oy] = cellOf(own), ex = opens(w, ox, oy).filter(d => d !== (own.h + 2) % 4);
    w.setWant(w.ownerSeat, ex.length ? ex[0] : (own.h + 2) % 4);
    const at = w.ghosts[1].x + ":" + w.ghosts[1].y;
    w.stepTick();
    assert.equal(w.loopErr || null, null);
    assert.notEqual(w.ghosts[1].x + ":" + w.ghosts[1].y, at, "tick " + t + ": the one behind moved");
  }
  const a = w.ghosts[0], b = w.ghosts[1];
  assert.ok(Math.abs(a.x - b.x) + Math.abs(a.y - b.y) >= 500, "half a cell apart after 30 ticks");
});

test("exitsOf: never the way back, the order starts at the ghost's colour index", () => {
  const w = ownedWorld(), [x, y] = crossing(w);
  clear(w);
  w.ghostSet(0, x, y, N, 0); w.ghostSet(2, x, y, N, 0);
  assert.deepEqual(exitsOf(w, w.ghosts[0]), [N, E, W]);
  assert.deepEqual(exitsOf(w, w.ghosts[2]), [W, N, E]);
});

test("stepTo: a ghost walking away from its target takes the truly nearest exit, not the first", () => {
  const w = ownedWorld(), [x, y] = crossing(w);
  clear(w, 0);
  w.ghostSet(0, x, y, N, 0);
  // the target is behind the ghost: every exit's plain distance ties, the true one does not
  const tx = x + 8, ty = y + 4;
  assert.ok(reachable(w, tx, ty));
  const next = stepTo(w, w.ghosts[0], key(tx, ty));
  const d = bfs(w, tx, ty, key(x, y));
  const best = Math.min(...[N, E, W].map(e => d.get(key(x + DIRS[e][0], y + DIRS[e][1]))));
  assert.equal(d.get(next), best);
  assert.deepEqual(xyOf(next), [x + 1, y], "east, towards it");
});

test("stepTo: an exit another ghost has just taken is left to it when the way round is short", () => {
  const w = ownedWorld(), [x, y] = crossing(w);
  clear(w, 0, 1);
  w.ghostSet(1, x, y, N, 0);
  const k = key(x + 4, y - 4);                         // east then north = north then east
  assert.deepEqual(xyOf(stepTo(w, w.ghosts[1], k)), [x + 1, y], "ghost 1 breaks the tie east");
  w.ghostSet(0, x + 1, y, E, 0);                       // ghost 0 walks down that exit
  const round = xyOf(stepTo(w, w.ghosts[1], k));
  assert.deepEqual(round, [x, y - 1], "north instead");
  const d = bfs(w, x + 4, y - 4, key(x, y));
  assert.ok(d.get(key(...round)) - d.get(key(x + 1, y)) <= DEFAULTS.SPREAD_DETOUR, "the way round is within SPREAD_DETOUR");
});

test("stepTo: next to the target or on it = the target itself", () => {
  const w = ownedWorld(), [x, y] = crossing(w);
  w.ghostSet(0, x, y, N, 0);
  assert.equal(stepTo(w, w.ghosts[0], key(x, y)), key(x, y));
  assert.equal(stepTo(w, w.ghosts[0], key(x, y + 1)), key(x, y + 1), "behind it too: the core turns it");
});

test("aside: a free ghost behind another turns into a free side exit; nobody in front = no answer", () => {
  const w = ownedWorld(), [x, y] = crossing(w);
  clear(w, 0, 1);
  w.ghostSet(1, x, y, N, 0);
  assert.equal(aside(w, w.ghosts[1]), null);
  w.ghostSet(0, x, y - 2, N, 0);
  const k = aside(w, w.ghosts[1]);
  assert.ok(k === key(x + 1, y) || k === key(x - 1, y), "a side exit");
  w.ghostSet(0, x, y - 2, S, 0);
  assert.equal(aside(w, w.ghosts[1]), null, "one coming the other way is not followed");
});

test("POSITION: four slots are four cells, at every point of the maze", () => {
  const w = ownedWorld();
  for (const point of cells(w)){
    const own = [0, 1, 2, 3].map(slot => cellFor(w, { point, slot }));
    assert.equal(new Set(own).size, 4, "point " + point);
    assert.equal(spreadCells(w, point)[0], key(...point));
  }
});

test("four ghosts sent to one point do not walk there on one spot", () => {
  const w = ownedWorld(5), own = w.heroes[w.ownerSeat];
  const intr = w.heroes.find(h => h.id !== w.ownerSeat);
  const point = corridor(w, 6);
  const far = cells(w).filter(([cx, cy]) => Math.abs(cx - point[0]) + Math.abs(cy - point[1]) > 30)[0];
  for (let i = 0; i < 4; i++)
    assert.ok(w.applyCmd(w.ownerSeat, { k: "tpl", ghost: i, kind: "ghost.position", point, range: DEFAULTS.CMD_RANGE_MIN, slot: i }));
  let stacked = 0;
  const T = 300;
  for (let t = 0; t < T; t++){
    w.setPos(intr.id, ...far, opens(w, ...far)[0]);
    const [ox, oy] = cellOf(own), ex = opens(w, ox, oy).filter(d => d !== (own.h + 2) % 4);
    w.setWant(w.ownerSeat, ex.length ? ex[t % ex.length] : (own.h + 2) % 4);
    w.stepTick();
    assert.equal(w.loopErr || null, null);
    const at = w.ghosts.map(g => String(cellOf(g)) + ":" + g.h);
    if (new Set(at).size < at.length) stacked++;
  }
  assert.ok(stacked * 100 <= T * 5, "same cell and heading in " + stacked + " of " + T + " ticks");
});

// owner 2026-12-09: in a maze nobody owns yet (the classic ghosts) the four
// chased the hero down one shortest way, one behind the other. The ghosts of
// that maze keep apart too: the one behind is slower and a chaser's way to
// the hero is its own. The page's own map and numbers, the hero standing.
const Live = (await import("./fixtures/core.mjs")).onMapLive("maze-28x31");
function fileShare(seed){
  const w = Live.createWorld({ seed, mode: "conquest", nHeroes: 1, ghosts: 4 });
  assert.equal(w.mode, "conquest");
  w.start();
  let samples = 0, file = 0;
  for (let t = 0; t < 1500 && w.heroes[0].alive; t++){
    w.stepTick();
    assert.equal(w.loopErr || null, null);
    if (t < 150 || t % 3) continue;
    samples++;
    const behind = w.ghosts.filter(g => !g.eaten && taken(w, g, g.h, DEFAULTS.SPREAD_GAP + 1));
    if (behind.length >= 2) file++;
  }
  return { samples, file };
}

test("a maze nobody owns: the chasing ghosts do not walk in one file", () => {
  for (const seed of [1, 3, 5]){
    const { samples, file } = fileShare(seed);
    assert.ok(samples > 50, "seed " + seed + ": enough to see");
    assert.ok(file * 100 <= samples * 10, "seed " + seed + ": two or more behind another in " + file + " of " + samples);
  }
});

test("a maze nobody owns: the ghost right behind another is slower", () => {
  const w = Live.createWorld({ seed: 3, mode: "conquest", nHeroes: 1, ghosts: 4 });
  const lane = [];   // a north-south corridor four cells long
  for (let cy = 1; cy < w.ROWS - 4; cy++) for (let cx = 1; cx < w.COLS - 1; cx++)
    if ([0, 1, 2, 3].every(i => String(opens(w, cx, cy + i)) === "0,2")) lane.push([cx, cy]);
  const [x, y] = lane[0];
  clear(w, 0, 1);
  w.ghostSet(0, x, y + 2, S, 0); w.ghostSet(1, x, y, S, 0);
  const pace = g => w.machine.value("speed", "ghost", "pace", w, g).k;   // k: the speed
  assert.ok(trailing(w, w.ghosts[1]));
  const slow = pace(w.ghosts[1]);
  w.ghostSet(0, 9, 9, W, 0);   // nobody in front any more
  assert.ok(!trailing(w, w.ghosts[1]));
  assert.ok(slow > 0 && slow < pace(w.ghosts[1]), "slower behind another, never stopped: " + slow + " < " + pace(w.ghosts[1]));
});
