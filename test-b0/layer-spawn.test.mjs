// layer-spawn.test.mjs — state machine Task 10: spawning is the machine's
// `spawn` layer, spawn[state][world|ghost|cell][prop] (src/config/layers/
// spawn.json, methods and checks in src/core/machine/spawn.js): a new ghost
// (world.ghost: the nest in turn; then its rest), an eaten ghost sent off as
// eyes (ghost.repel: a nest cell far from the heroes, else any open nest
// cell, else a far random cell), the random energizers (world.energizer)
// under the cap,
// and the towers' old hooks kindAt / energReserved as the plugin's checks,
// methods and rows (cell.kind, world.reserved). Every distance and count is
// a config path (spawn.*); the rnd draws are the old core's, try for try.
// Maps are data (2026-11-18): every world is a map, so the generated maze's
// rows (openBirth: a far random birth; openMap: no nest; energStart: 4 random
// start energizers) are gone; the worlds below name their map.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const Core = await import("./fixtures/core.mjs");
const { NUMBERS, DEFAULTS } = await import("../src/config/numbers.js");
const { BASE_TABLES } = await import("../src/config/layers/index.js");
const { HOOKS, loadPlugins } = await import("../src/core/plugins.js");
const { SPAWN_CHECKS } = await import("../src/core/machine/spawn.js");

const PAC = fs.readFileSync(new URL("../mazes/pacman-28x31.txt", import.meta.url), "utf8");
const WEAVE = fs.readFileSync(new URL("../mazes/weave-50x70.txt", import.meta.url), "utf8");
const spawn = (w, obj, prop, subject) => w.machine.value("spawn", obj, prop, w, subject);
const rn = (w) => JSON.parse(w.serialize()).rn;
const cellOf = (w, o) => [Math.round(o.x / w.SCALE), Math.round(o.y / w.SCALE)];
// the Manhattan distance (cells) from (x, y) to the nearest alive hero
const heroDist = (w, [x, y]) => Math.min(...w.heroes.filter(h => h.alive)
  .map(h => { const [hx, hy] = cellOf(w, h); return Math.abs(x - hx) + Math.abs(y - hy); }));
const isGsawn = (w, [x, y]) => w.gsawns.some(c => c[0] === x && c[1] === y);

test("spawn: the layer's rows", () => {
  const R = ["spawnRest", "spawn.ghostRest.min", "spawn.ghostRest.span"];
  const FAR = ["spawnFar", "spawn.farDist", "spawn.ghostTries"];
  const EYES = ["asEyes", "ghosts.default.respawn"];
  const { "//": note, ...rows } = BASE_TABLES.spawn;
  assert.equal(typeof note, "string");
  assert.deepEqual(rows, {
    nestBirth:  { world: { ghost: [["spawnAtGsawns"], R] } },
    nestOpen:   { ghost: { repel: [["teleportFar", "spawn.gsawnDist"], EYES] } },
    nestShut:   { ghost: { repel: [FAR, EYES] } },
    // maps are data: a random pickup of the kind "energizer" (maps.json
    // pickups) at a valid cell; no distance to the heroes (energizerDist gone)
    energRoom:  { world: { energizer: [["placePickup", "energizer", "spawn.energizerTries"]] } },
    // state machine Task 13: the spawn queue's release at the leader's centre
    // (was sim.js decideHero; queueDue = leads, queueReady, ghostRoom)
    queueDue:   { hero: { release: [["releaseQueue"]] } },
  });
  // the energizer schedule names no distance of its own any more
  assert.deepEqual(BASE_TABLES.timers.default.world.schedule,
    [["every", "energizers.recharge", "spawnEnergizer"]]);
});

test("spawn: far spot ≥ farDist from every hero or fallback after tries", () => {
  const FAR = DEFAULTS.FAR_DIST, MIN = DEFAULTS.GHOST_REST_MIN, SPAN = DEFAULTS.GHOST_REST_SPAN;
  // maps are data: births go round the nest (no far random birth any more);
  // the far random cell is the repel of a shut nest. Weave (50x70) leaves
  // room for 4 heroes and a far cell.
  for (const seed of [3, 9, 21]){
    const w = Core.createWorld({ seed, nHeroes: 4, layout: WEAVE });
    w.ghosts = [];
    for (let i = 0; i < 3; i++){
      const g = spawn(w, "world", "ghost", w);
      assert.equal(g, w.ghosts[i], "the new ghost");
      assert.equal(g.ci, i);
      assert.ok(isGsawn(w, cellOf(w, g)), "seed " + seed + ": born on a nest cell");
      assert.ok(g.rest >= MIN && g.rest < MIN + SPAN, "rest in [min, min + span)");
      assert.ok(g.h >= 0 && g.moving && !g.eaten);
    }
    // repelled with the nest shut (a wall cell inside a wall block, no open
    // neighbour): far from every hero, as eyes for the respawn time
    w.gsawns = [[3, 3]];
    assert.ok(!SPAWN_CHECKS.gsawnOpen(w), "nestShut");
    const g = w.ghosts[0];
    spawn(w, "ghost", "repel", g);
    assert.ok(heroDist(w, cellOf(w, g)) >= FAR, "seed " + seed + ": far from every hero");
    assert.equal(g.eaten, true);
    assert.equal(g.rest, DEFAULTS.RESPAWN_MS);
    // no cell found in GHOST_TRIES tries: the repelled one stays
    w.reach = new Set();
    const at = [g.x, g.y], r0 = rn(w);
    g.eaten = false;
    spawn(w, "ghost", "repel", g);
    assert.deepEqual([g.x, g.y, g.eaten], [...at, false], "stays where it was");
    assert.equal(rn(w) - r0, 2 * DEFAULTS.GHOST_TRIES, "y and x per try");
  }
  // the old opts knob respawnMs still wins over the number
  const k = Core.createWorld({ seed: 3, respawnMs: 777, layout: PAC });
  spawn(k, "ghost", "repel", k.ghosts[0]);
  assert.equal(k.ghosts[0].rest, 777);
  // fixed map: births go round the nest; the repelled go to a nest cell far
  // from the heroes, else to any open nest cell, else far at random
  const p = Core.createWorld({ seed: 5, layout: PAC });
  p.ghosts = [];
  p.maxGhosts = p.gsawns.length + 1;     // room for a full round and one more
  const gs0 = p.gsI;                     // the creation's births took their turns
  for (let i = 0; i < p.gsawns.length + 1; i++){
    const g = spawn(p, "world", "ghost", p);
    assert.deepEqual(cellOf(p, g), p.gsawns[(gs0 + i) % p.gsawns.length], "nest cell in turn");
  }
  assert.equal(p.gsI, gs0 + p.gsawns.length + 1);
  const g = p.ghosts[0];
  g.x = g.y = 0;
  spawn(p, "ghost", "repel", g);
  assert.ok(isGsawn(p, cellOf(p, g)) && g.eaten);
  assert.ok(heroDist(p, cellOf(p, g)) >= DEFAULTS.GSAWN_DIST);
  const q = Core.createWorld({ seed: 5, layout: PAC, numbers: { GSAWN_DIST: 50 } });
  const r0 = rn(q);
  spawn(q, "ghost", "repel", q.ghosts[0]);
  assert.ok(isGsawn(q, cellOf(q, q.ghosts[0])), "no nest cell far enough: any open one");
  assert.equal(rn(q) - r0, 2, "the cell, then the heading");
  q.gsawns = [];
  spawn(q, "ghost", "repel", q.ghosts[0]);
  assert.ok(heroDist(q, cellOf(q, q.ghosts[0])) >= DEFAULTS.FAR_DIST, "no nest: far at random");
  // the two nest states by gsawnOpen (pure: no draw), each one leaf
  const ck = SPAWN_CHECKS.gsawnOpen;
  const s = Core.createWorld({ seed: 5, layout: PAC });
  assert.ok(ck(s), "the real nest is open: nestOpen");
  const r2 = rn(s);
  spawn(s, "ghost", "repel", s.ghosts[0]);
  assert.ok(isGsawn(s, cellOf(s, s.ghosts[0])), "nestOpen: to a nest cell");
  assert.equal(rn(s) - r2, 2, "nestOpen: the cell, then the heading; no random search");
  // a shut nest: the corner wall (0, 0), no open neighbour
  s.gsawns = [[0, 0]];
  assert.ok(!ck(s), "nestShut");
  spawn(s, "ghost", "repel", s.ghosts[0]);
  const at = cellOf(s, s.ghosts[0]);
  assert.ok(!isGsawn(s, at) && heroDist(s, at) >= DEFAULTS.FAR_DIST, "nestShut: far at random");
  assert.ok(s.ghosts[0].eaten && s.ghosts[0].rest === DEFAULTS.RESPAWN_MS);
  // full: no birth, no draw
  const f = Core.createWorld({ seed: 3, layout: PAC });
  while (f.ghosts.length < f.maxGhosts) spawn(f, "world", "ghost", f);
  const r1 = rn(f);
  assert.equal(spawn(f, "world", "ghost", f), undefined);
  assert.equal(rn(f), r1);
});

test("spawn: energizer respects kindAt and reserved count", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest" });
  const towers = w.layerState.towers.list;
  assert.equal(spawn(w, "world", "reserved", w), 4, "four tower energizers");
  // owner 2026-11-28: reserved counts the tower energizers in place (one
  // eaten comes back later), not the untaken towers
  w.energ.delete(towers[0].key);
  assert.equal(spawn(w, "world", "reserved", w), 3);
  w.energ.add(towers[0].key);
  assert.equal(w.kindAt(towers[0].key), "tower");
  assert.equal(w.kindAt(towers[0].key + 1), undefined);
  const c = Core.createWorld({ seed: 3 });
  assert.equal(spawn(c, "world", "reserved", c), undefined, "classic: no towers, nothing reserved");
  // the cap counts only the energizers nobody reserves
  w.dots.clear();
  for (let i = 0; i < 20; i++) w.spawnEnerg();
  assert.equal(w.energ.size - 4, DEFAULTS.ENERG_MAX);
  const r0 = rn(w);
  w.spawnEnerg();
  assert.equal(rn(w), r0, "capped: no try, no draw");
  // a claimed cell gets no random energizer, even with its tower gone:
  // only the tower cells are reachable, many tries
  const keep = (v) => {
    for (const t of v.layerState.towers?.list ?? []) t.taken = true;
    v.energ.clear(); v.dots.clear();
    v.reach = new Set(towers.map(t => (t.key % 1000) * v.COLS + ((t.key / 1000) | 0)));
    v.spawnEnerg();
    return v.energ.size;
  };
  const numbers = { ENERG_TRIES: 5000 };
  assert.equal(keep(Core.createWorld({ seed: 3, mode: "conquest", numbers })), 0, "towers claim them");
  // maps are data: a tower cell is the map's (T), special without the
  // plugin too, so it never takes a random pickup
  assert.equal(keep(Core.createWorld({ seed: 3, mode: "conquest", numbers, plugins: [] })), 0,
    "no towers plugin: the map's tower cell is still special");
  // the hooks are gone: the plugin's checks, methods and rows instead
  assert.ok(!HOOKS.includes("kindAt") && !HOOKS.includes("energReserved"));
  for (const h of ["kindAt", "energReserved"])
    assert.throws(() => loadPlugins([{ id: "p", version: 1, hooks: { [h](){} } }]),
      new RegExp("unknown hook " + h));
  const T = Core.STD_PLUGINS.find(p => p.id === "towers");
  assert.deepEqual(Object.keys(T.tables.spawn), ["towerCell", "towersStand"]);
  assert.ok(T.checks.isTowerCell && T.checks.hasTowers && T.methods.towerKind && T.methods.untakenTowers);
});

// maps are data: a random pickup's only rule is a valid cell (open,
// reachable, an open neighbour, not special, no pickup, no hero or ghost on
// it); the distance to the heroes is gone. One reachable cell, many tries.
test("spawn: a random pickup goes to a valid cell, no distance rule", () => {
  const numbers = { ENERG_TRIES: 5000 };
  const only = (v, x, y) => { v.energ.clear(); v.dots.clear(); v.reach = new Set([y * v.COLS + x]); };
  const w = Core.createWorld({ seed: 3, layout: PAC, numbers });
  const h = w.heroes[0], [hx, hy] = cellOf(w, h);
  const [nx, ny] = [[hx + 1, hy], [hx - 1, hy]].find(([x, y]) => w.cell(x, y));
  only(w, nx, ny);
  w.spawnEnerg();
  assert.deepEqual([...w.energ], [nx * 1000 + ny], "next to a hero: no distance rule");
  only(w, hx, hy);
  w.spawnEnerg();
  assert.equal(w.energ.size, 0, "a hero on the cell");
  h.alive = false;
  w.spawnEnerg();
  assert.equal(w.energ.size, 1, "a dead hero takes no cell");
  const g = w.ghosts[0], [gx, gy] = cellOf(w, g);
  only(w, gx, gy);
  w.spawnEnerg();
  assert.equal(w.energ.size, 0, "a ghost on the cell");
  only(w, nx, ny);
  w.dots.add(nx * 1000 + ny);
  w.spawnEnerg();
  assert.equal(w.energ.size, 0, "a pickup (a dot) on the cell");
  const t = w.towerCells[0];
  only(w, (t / 1000) | 0, t % 1000);
  w.spawnEnerg();
  assert.equal(w.energ.size, 0, "classic: the map's tower cell is special too");
  // the kind is a loader argument kind: a row of maps.json pickups, else a load error
  const pick = (kind) => () => loadPlugins([{ id: "p", version: 1,
    tables: { spawn: { energRoom: { world: { x: [["placePickup", kind, "spawn.energizerTries"]] } } } } }]);
  assert.doesNotThrow(pick("energizer"));
  assert.throws(pick("gem"), /unknown argument gem/, "no row of maps.json pickups: a load error");
});

test("spawn: rnd draws per try unchanged", () => {
  // the rnd position after creation and after 400 ticks, measured on the
  // core before the spawn layer (02982b9). Maps are data: the cases that ran
  // a generated maze run a map now (weave-50x70 where 4 heroes or conquest
  // need the room); their values were measured on 02982b9 with the same
  // maps (a worktree of that commit; also equal on 9df9faa, the commit
  // before maps are data). The pacman case is unchanged.
  // bombs (2026-11-18): the @400 counts grow. Creation is unchanged (no box
  // before play); bombs.recharge (artifacts T1: artifacts.spawn.every) is 900 ticks, so in 400 ticks the box
  // schedule runs once, at attempt tick 0 after the energizer (Ruling 5),
  // 2 draws per try: +12 classic3, +4 classic9x4, +52 pacman, +8 conquest,
  // +6 owned at tick 1. classic9x4 and conquest keep exactly that offset to
  // tick 400; in classic3, pacman and owned the shifted values change the
  // ghosts' wander, so their later counts drift (63 -> 80, 50 -> 101,
  // 72 -> 73). The same runs without the bombs plugin give the old counts
  // (63, 8, 50, 12, 72); a failed try still draws only y and x (below).
  // artifacts T7: the bombs plugin and its box schedule are gone (the floor
  // comes in Task 8): back to those counts (80 -> 63, 12 -> 8, 101 -> 50,
  // 20 -> 12, 73 -> 72).
  // artifacts T8: the floor schedule (artifacts.spawn.every, 900 ticks) runs
  // once in 400 ticks, at attempt tick 0 after the energizer, and places one
  // pile: one pickType draw, then 2 draws per placePickup try. Creation is
  // unchanged; the @400 counts grow (63 -> 82, 8 -> 19, 50 -> 81, 12 -> 21,
  // 72 -> 91): the extra draw shifts which cells are tried and the ghosts'
  // wander after it.
  // playtest 2026-11-28 ("30сек са времето когато се появяш когато те
  // хванат"): conquest.cooldown 30 -> 5 s, so the conquest run's hero is back
  // sooner and the attempt's reset spawns earlier (conquest@400 21 -> 23)
  const BEFORE = { classic3: 2, "classic3@400": 82, classic9x4: 4, "classic9x4@400": 19,
    pacman: 2, "pacman@400": 81, conquest: 2, "conquest@400": 23, owned: 4, "owned@400": 91 };
  const cases = { classic3: { seed: 3, layout: PAC }, classic9x4: { seed: 9, nHeroes: 4, layout: WEAVE },
    pacman: { seed: 5, layout: PAC }, conquest: { seed: 3, mode: "conquest", layout: WEAVE },
    owned: { seed: 4, mode: "conquest", owned: true, nHeroes: 4, layout: WEAVE } };
  const now = {};
  for (const [k, o] of Object.entries(cases)){
    const w = Core.createWorld(o);
    now[k] = rn(w);
    w.start();
    for (let i = 0; i < 400; i++) w.stepTick();
    now[k + "@400"] = rn(w);
  }
  assert.deepEqual(now, BEFORE);
  // a failed try draws y and x: nothing more
  const w = Core.createWorld({ seed: 3 });
  w.energ.clear(); w.reach = new Set();
  const r0 = rn(w);
  w.spawnEnerg();
  assert.equal(rn(w) - r0, 2 * DEFAULTS.ENERG_TRIES);
});

test("numbers: spawn.* defaults equal old constants", () => {
  const OLD = {
    ENERG_TRIES: ["spawn.energizerTries", 60],          // spawnEnerg's tries
    GHOST_TRIES: ["spawn.ghostTries", 80],              // spawnGhost / killCheck tries
    GSAWN_DIST: ["spawn.gsawnDist", 10],                // killCheck: a nest cell this far
    FAR_DIST: ["spawn.farDist", 14],                    // spawnGhost / killCheck: far
    GHOST_REST_MIN: ["spawn.ghostRest.min", 350],       // rest: 350 + rnd * 250
    GHOST_REST_SPAN: ["spawn.ghostRest.span", 250],
  };
  for (const [k, [at, v]] of Object.entries(OLD)){
    assert.equal(NUMBERS[k].at, at, k);
    assert.equal(DEFAULTS[k], v, k);
  }
  assert.ok(!Object.values(NUMBERS).some(e => e.at === "energizers.heroDistance"), "one number per meaning");
  // maps are data: the generated maze's start energizers are gone
  for (const k of ["ENERG_START", "ENERG_START_DIST"]) assert.equal(NUMBERS[k], undefined, k);
});
