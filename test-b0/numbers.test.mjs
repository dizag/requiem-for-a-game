// numbers.test.mjs — the game-numbers table (src/config/numbers.js):
//  1. every entry has an integer default inside [min, max], a unit and a note;
//  2. the defaults equal today's constants (sim.js, the old base-rules.js, siege, relay);
//  3. mergeNumbers(undefined) is the frozen defaults; an override changes only
//     its own key;
//  4. anything that is not a plain object of known keys with integer values in
//     range is refused with "numbers: <why>" (checkNumbers gives the why).
import { test } from "node:test";
import assert from "node:assert/strict";
import { NUMBERS, DEFAULTS, mergeNumbers, checkNumbers } from "../src/config/numbers.js";

const TODAY = {
  KILL_MC: 550, GSPD_FRT: 761, GSPD_DOT: 543, RESPAWN_MS: 3000,
  // state machine Task 5: hero and ghost pace (ms/cell) and its progress step;
  // the ghost pace is measured from the old core (604 → 362), GSPD is gone
  // owner 2026-12-05: about 25% faster (was hero 520/11/330, ghost 604/14/362)
  // owner 2026-12-06: 20% faster again (was hero 400/8/255, ghost 465/11/280)
  HERO_PACE: 333, HERO_EVERY: 40, HERO_BY: 7, HERO_MIN: 212, LATE_TURN_MC: 750,
  EARLY_TURN_MC: 600,                  // owner 2026-12-12: "the turn right when I press" (new number)
  SEEN_TURN_MC: 2000,                  // owner 2026-12-18: the turn at the junction of the press; covers the input delay only
  GHOST_PACE: 388, GHOST_EVERY: 40, GHOST_BY: 9, GHOST_MIN: 233,
  HPOW: 1100, RECHARGE_TICKS: 3600, ENERG_MAX: 2, COOLDOWN_TICKS: 100,
  TOWER_RESPAWN: 600,                  // owner 2026-11-28: the flag energizer comes back after 30 s
  WON_NOTICE_MS: 7000,                 // owner 2026-12-06: the "maze conquered" line fades after 7 s (new number)
  CQ_NEED_PCT: 0,                      // owner 2026-11-29: the 4 flags alone take your maze
  // owner 2026-12-06 ("they don't chase you at all"): they see farther and scatter
  // less (was sight 14 cells, cycle 15 s with 7 s scatter, search 24 steps)
  CHASE_MC: 20000, SCT_PERIOD: 400, SCT_WINDOW: 80,
  DEFEND_MC: 12000,                    // owner 2026-12-06: owned, no template: it goes for an intruder it sees (new number)
  POW_MS: 8000, POW_SHORT_MS: 4000,
  NEED_PCT: 0,                         // owner 2026-12-06: the flags alone take a foreign maze too
  DOT_BACK: 400, TOWER_BACK: 600, ATTACK_COOL: 0,
  SHIELD_TICKS: 60, SPAWN_SHIELD: 60, AWAY_TICKS: 300,   // siege-answers Q6: = relay.resume
  GATE_OPEN: 30, GATE_GAP: 20, GATE_HOLD: 20, GATE_MAX_WAIT: 120, GATE_BURST: 10,   // the portals, owner 2027-01-01 (new numbers)
  GATE_NEAR: 4, GATE_FAR: 5, GATE_CLEAR: 2,
  GATE_EDGE_NEAR: 10, GATE_EDGE_FAR: 12,   // owner 2027-01-01: the edge portals turn on earlier (new numbers)
  LAG_CUT: 1000, RESUME_MS: 15000,
  XC_HOLD: 60000,                      // siege-answers Q7 (new number)
  PAUSE_HOLD: 10000,                   // owner 2026-12-05: a hidden tab holds the others at most 10 s (new number)
  BACK_FIRST: 600, BACK_MAX: 5000,      // seat states Task 2: the way back waits 0.6 s doubling to 5 s (new numbers)
  LINE_KEEP: 2000,                     // seat states Task 5: the RESUMING line clears after 2 s of play (new number)
  REOPEN_GAP: 10000,                   // seat states Task 4: my maze reopens at most once per 10 s (new number)
  VACATE_MS: 0,                        // owner 2026-12-05: a maze never disappears (new number)
  HUNT_GSPD: 850, AMBUSH_RANGE: 3, AMBUSH_ESCAPE: 12,   // AMBUSH_JOIN went (follow-up 3: all join)
  AMBUSH_REST: 200,
  BAIT_RADAR: 10,                       // ghost-command Task 3: the bait radar, path cells
  GHOST_ROAM: 2,                       // ambush-pincer Task 2 (new number)
  RUSH_RANGE: 3, RUSH_GSPD: 1300,      // ghost modifiers Task 2 (new numbers)
  SEARCH_DEPTH: 40,                    // state machine Task 4 (was the literal 24 in sim.js); owner 2026-12-06: 40
  WANDER_DOT: 60, WANDER_OPEN: 85,     // state machine Task 8 (were literals in sim.js)
  WANDER_REST_MIN: 500, WANDER_REST_SPAN: 700,
  SCORE_DOT: 10, SCORE_ENERG: 100, SCORE_GHOST: 150,   // state machine Task 6 (literals in base-rules.js)
  // ENERG_HERO_DIST (spawn.energizerDist, 6) went with maps are data: a
  // random pickup has one rule, a valid cell (no distance to the heroes)
  // state machine Task 10 (spawn.*): spawnEnerg's 60 tries, spawnGhost /
  // killCheck's 80 tries, 10 / 14 cells, rest 350 + rnd * 250
  ENERG_TRIES: 60, GHOST_TRIES: 80,
  GSAWN_DIST: 10, FAR_DIST: 14, GHOST_REST_MIN: 350, GHOST_REST_SPAN: 250,
  // follow-up commit 1 (were literals in sim.js createWorld): freeSpots'
  // ring 6 and gap 1.6 cells, the spawnQueue, maxGhosts, the start ghosts.
  // Maps are data (commit 2): the generated maze's numbers are gone
  // (ENERG_START, ENERG_START_DIST, REL_GEN_*, GHOSTS_MAX_GEN,
  // GHOSTS_MAX_BASE, GHOSTS_START_GEN, START_ROW, DOT_DENSITY, MAZE_SEEDS,
  // LOOP_CHANCE, START_ROOM, START_EXIT, START_CLEAR); the map values keep
  // their keys and values (paths spawn.release.*, ghosts.max, ghosts.start)
  HERO_RING: 6, HERO_GAP: 1600,
  REL_FIX_1: 40, REL_FIX_2: 110, REL_FIX_3: 180, REL_FIX_N: 1,
  GHOSTS_MAX_FIX: 4, GHOST_PER_HEROES: 2,
  GHOSTS_START_FIX: 1,
  GHOSTS_OWNED: 4,                     // owner 2026-12-08: an owned maze always has 4 ghosts (new number)
  // maps-are-data commit 1: the owner command limits (were literals 2..6
  // points / range 1..8 in ghost-route, ghost-patrol and the command panel)
  ROUTE_MIN: 2, ROUTE_MAX: 6, CMD_RANGE_MIN: 1, CMD_RANGE_MAX: 8,
  CMD_RANGE_DEF: 3, GUARD_HALF: 3, PATROL_AREA: 6,   // owner 2026-12-08: path steps, a circle (was a 3-cell square half)
  POSITION_GAP: 2, SPREAD_GAP: 2, SPREAD_SIGHT: 4, SPREAD_DETOUR: 8, SPREAD_GSPD: 700,   // owner 2026-12-08: the ghosts keep apart
  POSITION_SPREAD: 4, PERSONA_AHEAD: 6,   // owner 2026-12-08: POSITION and the ghosts' personalities (new numbers)
  // command panel Task 3 fix: the small plan's drawing sizes (% values)
  PLAN_FADE: 60, PLAN_HERO_R: 45, PLAN_ME_R: 70, PLAN_GHOST: 80, PLAN_RING_GAP: 25, PLAN_ICON: 100,
  PLAN_ROUTE_R: 6, PLAN_ROUTE_FONT: 9,
  // command panel minors: the route disc covers drawRoute's ring (M6); the
  // panel re-reads a ghost's order from the game 4 s after a send (M2;
  // review m2: above the relay's XC_TTL 2 s + an RTT)
  PLAN_ROUTE_COVER: 40, PLAN_TOWER: 85, PANEL_SYNC: 80,
  // the plan draws a route along the maze: see-through, dashed (owner 2026-12-08)
  PLAN_PATH_ALPHA: 55, PLAN_PATH_DASH: 30,
  // bombs T1 (new numbers, bombs spec 2026-11-18): fuse 2 s, range 3 cells,
  // flame 0.5 s; Artifacts T1: give, max and
  // recharge went to src/config/artifacts.json (types.bombs.count / max,
  // spawn.every); T8: onMap went to artifacts.spawn.onMap
  BOMB_FUSE: 60, BOMB_RANGE: 3, BOMB_FLAME: 10,
  // artifacts T1 (artifacts spec 2026-11-22 §6.1, the common sections of
  // artifacts.json): a new artifact every 45 s, at most 3 on the floor; hero
  // hp 5 of at most 10; a bomb takes 2 hp (of a shield) and kills a hero
  ART_SPAWN_EVERY: 900, ART_ON_MAP: 3, HERO_HP: 5, HERO_HP_MAX: 10,
  BOMB_SHIELD_DAMAGE: 2, BOMB_KILLS: 1,
  // world-map Task 4 (new numbers): the store writes every 2 s, keeps 100
  // ledger entries per player; transit fee 100, a slider 50..350 step 10 (owner 2026-12-20)
  WORLD_FLUSH_MS: 2000, WALLET_LEDGER_KEEP: 100,
  TRANSIT_FEE: 100, TRANSIT_FEE_MIN: 50, TRANSIT_FEE_MAX: 350, TRANSIT_FEE_STEP: 10,
  // world-map Task 11 (a new number): the page's world map, 24 px per square
  WORLDMAP_CELL_PX: 40, WORLDMAP_PULSE_MS: 900, WORLDMAP_PING_MS: 1400, WORLDMAP_GOAL_MS: 1600, WORLDMAP_FRAME_PX: 2, WAIT_MAX: 8000, WAIT_PAINT: 100, WAIT_MAZE_FRAMES: 3, MARKET_WAIT_MS: 8000, WAIT_SPIN: 900, PLAN_WAIT_RING: 90, PLAN_WAIT_MIN: 6,
  EVENT_LOG_SHOW_MS: 4500, EVENT_LOG_FADE_MS: 600, EVENT_LOG_MAX: 5, EVENT_LOG_DOTS_STEP: 25,
  // maze tempo numbers (spec 2026-12-06)
  TEMPO_BASE_MAZE: 160, TEMPO_BASE_WEAVE: 160, TEMPO_MIN: 80, TEMPO_MAX: 150,
  TEMPO_STEP: 5, TEMPO_COUNTDOWN: 100, TEMPO_COOLDOWN: 20000,
  // world-map final review (a new number): one stay adds at most 100000 points
  WALLET_EARN_MAX: 100000, WALLET_RATE_MAZE: 100, WALLET_RATE_WEAVE: 28,
  // economy T1 (new numbers, economy spec 2026-11-21): a package every 60 s,
  // at most 3 open, 2..4 squares away, 100 points per square, 10 min life;
  // shop: rescue 4000, at most 1 rescue held
  MISSION_EVERY_MS: 60000, MISSION_MAX_OPEN: 3, MISSION_DIST_MIN: 2,
  MISSION_DIST_MAX: 4, MISSION_PER_SQUARE: 700, MISSION_DEADLINE_MS: 600000,
  SHOP_RESCUE_PRICE: 4000, SHOP_RESCUE_MAX: 1,
  MARKET_FEE_PCT: 10, MARKET_FEE_STEP_PCT: 1, MARKET_FEE_MIN_PCT: 3,   // Market T1
  MARKET_COURIER_MAX: 3,   // Market part 2 T3
  // artifacts T1: the bomb's price is types.bombs.price
};

test("every entry: integer def in [min, max], unit and note", () => {
  assert.ok(Object.isFrozen(NUMBERS));
  for (const [k, e] of Object.entries(NUMBERS)) {
    assert.ok(Object.isFrozen(e), k + " frozen");
    assert.ok(Number.isInteger(e.def), k + " def int");
    assert.ok(Number.isInteger(e.min) && Number.isInteger(e.max), k + " bounds int");
    assert.ok(e.min <= e.def && e.def <= e.max, k + " def in range");
    assert.ok(typeof e.unit === "string" && e.unit.length > 0, k + " unit");
    assert.ok(typeof e.note === "string" && e.note.trim().length > 0, k + " note");
  }
});

test("defaults equal today's constants, same key set", () => {
  assert.ok(Object.isFrozen(DEFAULTS));
  assert.deepEqual({ ...DEFAULTS }, TODAY);
  assert.deepEqual(Object.keys(NUMBERS).sort(), Object.keys(TODAY).sort());
  assert.equal(DEFAULTS.NEED_PCT, 0);
  assert.equal(DEFAULTS.GHOST_PACE, 388);
});

test("bombs numbers (spec table) (no two-thumb window)", () => {
  assert.equal(DEFAULTS.BOMB_FUSE, 60);      // 3.0 s
  assert.equal(DEFAULTS.BOMB_RANGE, 3);
  assert.equal(DEFAULTS.BOMB_FLAME, 10);     // 0.5 s
  assert.equal("BOMB_ON_MAP" in DEFAULTS, false);   // artifacts T8: spawn.onMap
  assert.equal("BOTH_THUMBS_MS" in DEFAULTS, false); // owner 2026-11-28: no two-thumbs use
});

test("AWAY_TICKS comes from relay.resume", () => {
  assert.equal(NUMBERS.AWAY_TICKS.at, "relay.resume");
  assert.equal(NUMBERS.AWAY_TICKS.conv, "secTicks");
  assert.equal(DEFAULTS.AWAY_TICKS * 50, DEFAULTS.RESUME_MS);
});

test("XC_HOLD: an owner command held 60 s is dropped (relay.xcHold)", () => {
  assert.equal(DEFAULTS.XC_HOLD, 60000);
  assert.equal(NUMBERS.XC_HOLD.at, "relay.xcHold");
  assert.equal(NUMBERS.XC_HOLD.conv, "secMs");
});

test("mergeNumbers: no override = frozen defaults; one override changes one key", () => {
  const d = mergeNumbers(undefined);
  assert.deepEqual(d, DEFAULTS);
  assert.ok(Object.isFrozen(d));
  assert.deepEqual(mergeNumbers({}), DEFAULTS);
  const m = mergeNumbers({ NEED_PCT: 50 });
  assert.ok(Object.isFrozen(m));
  assert.equal(m.NEED_PCT, 50);
  assert.deepEqual({ ...m, NEED_PCT: 0 }, { ...DEFAULTS });
  assert.equal(DEFAULTS.NEED_PCT, 0, "defaults untouched");
  assert.equal(checkNumbers(undefined), null);
  assert.equal(checkNumbers({ NEED_PCT: 50 }), null);
});

test("bad overrides are refused with numbers: <why>", () => {
  const bad = [
    [],
    null,
    5,
    "x",
    { FOO: 1 },
    { GHOST_PACE: "604" },
    { GHOST_PACE: 604.5 },
    { GHOST_PACE: NaN },
    { NEED_PCT: -1 },
    { NEED_PCT: NUMBERS.NEED_PCT.max + 1 },
    { KILL_MC: NUMBERS.KILL_MC.min - 1 },
    JSON.parse('{"__proto__": {"GHOST_PACE": 1}}'),
    { toString: 1 },
  ];
  for (const b of bad) {
    const why = checkNumbers(b);
    assert.equal(typeof why, "string", "checkNumbers " + JSON.stringify(b));
    assert.ok(why.length > 0);
    assert.throws(() => mergeNumbers(b), /^Error: numbers: /, JSON.stringify(b));
    assert.throws(() => mergeNumbers(b), (e) => e.message === "numbers: " + why);
  }
});

test("a non-plain object (class instance) is refused", () => {
  class X { constructor() { this.GHOST_PACE = 600; } }
  assert.match(checkNumbers(new X()), /./);
  assert.throws(() => mergeNumbers(new X()), /^Error: numbers: /);
});

test("each override value is read once: the checked value is the merged value", () => {
  // an enumerable getter that answers a legal value first, then a bad one
  let reads = 0;
  const over = {};
  Object.defineProperty(over, "GHOST_PACE", {
    enumerable: true,
    get() { reads++; return reads === 1 ? 700 : 999999; },
  });
  const m = mergeNumbers(over);
  assert.equal(reads, 1, "GHOST_PACE read once");
  assert.equal(m.GHOST_PACE, 700, "the merged value is the one that was checked");
});

// ---- config.json (Task 0): sections, base values, owner units
import { CONV, checkConfig } from "../src/config/numbers.js";
// the numbers' source: config.json plus artifacts.json's spawn / hero / bomb
// under `artifacts` (artifacts T1)
import { CONFIG } from "../src/config/numbers.js";

const clone = (o) => JSON.parse(JSON.stringify(o));
const leaves = (o, pre = "") => Object.entries(o).flatMap(([k, v]) =>
  v !== null && typeof v === "object" && !Array.isArray(v)
    ? leaves(v, pre + k + ".") : [pre + k]);
const setAt = (o, at, v) => {
  const ks = at.split("."), last = ks.pop();
  ks.reduce((n, k) => n[k], o)[last] = v;
};
const delAt = (o, at) => {
  const ks = at.split("."), last = ks.pop();
  delete ks.reduce((n, k) => n[k], o)[last];
};

// siege-answers Q6: relay.resume feeds both RESUME_MS and AWAY_TICKS (one
// number, two units); every other path feeds exactly one entry.
const SHARED = { "relay.resume": ["AWAY_TICKS", "RESUME_MS"] };

test("artifacts T1: the common rows read artifacts.json; a bad flag is refused", () => {
  assert.equal(NUMBERS.ART_SPAWN_EVERY.at, "artifacts.spawn.every");
  assert.equal(NUMBERS.BOMB_KILLS.at, "artifacts.bomb.killsHero");
  assert.deepEqual(CONFIG.artifacts, { spawn: { every: 45, onMap: 3 }, hero: { hp: 5, hpMax: 10 },
                                       bomb: { damage: 2, killsHero: true } });
  const c = clone(CONFIG);
  c.artifacts.bomb.killsHero = false;
  assert.equal(checkConfig(c, NUMBERS), null);
  c.artifacts.bomb.killsHero = 1;
  assert.match(checkConfig(c, NUMBERS), /artifacts\.bomb\.killsHero must be/);
  for (const k of ["BOMB_GIVE", "BOMB_MAX", "BOMB_RECHARGE", "SHOP_BOMB_PRICE"])
    assert.ok(!(k in NUMBERS), k + " gone");
});

test("config.json leaves and NUMBERS paths match (shared paths listed)", () => {
  const all = leaves(CONFIG).filter((p) => !p.startsWith("base.") && !p.startsWith("keys.") && !p.startsWith("desktop.") && !p.startsWith("audio."));
  const paths = Object.values(NUMBERS).map((e) => e.at);
  assert.deepEqual([...all].sort(), [...new Set(paths)].sort());
  const users = (at) => Object.keys(NUMBERS).filter((k) => NUMBERS[k].at === at).sort();
  for (const at of new Set(paths))
    assert.deepEqual(users(at), SHARED[at] || users(at).slice(0, 1), at + " used by " + users(at));
  for (const [k, e] of Object.entries(NUMBERS))
    assert.ok(Object.prototype.hasOwnProperty.call(CONV, e.conv), k + " conv " + e.conv);
  assert.equal(checkConfig(CONFIG, NUMBERS), null);
});

test("DEFAULTS are exactly today's internal values", () => {
  for (const [k, e] of Object.entries(NUMBERS))
    assert.equal(DEFAULTS[k], CONV[e.conv](e.at.split(".").reduce((n, s) => n[s], CONFIG), CONFIG.base, CONFIG), k);
  assert.deepEqual({ ...DEFAULTS }, TODAY);
});

test("each converter turns a sample into the internal unit", () => {
  const rows = [
    ["speedPct", 92, 920],
    ["pctMil", 76.1, 761],
    ["cellPct", 55, 550],
    ["cellsMc", 14, 14000],
    ["cells", 7, 7],
    ["secTicks", 10, 200],
    ["secMs", 8, 8000],
    ["plain", 75, 75],
    ["flag", true, 1],
  ];
  assert.deepEqual(rows.map((r) => r[0]).sort(), Object.keys(CONV).sort(), "one row per CONV key");
  for (const [c, v, want] of rows) assert.equal(CONV[c](v), want, c);
  const b = { speed: 50, cell: 2, second: 0.5 };
  assert.equal(CONV.speedPct(92, b), 1840);
  assert.equal(CONV.cellPct(55, b), 1100);
  assert.equal(CONV.secTicks(10, b), 100);
});

test("doubling base.second doubles every time value", () => {
  const c = clone(CONFIG);
  c.base.second = 2;
  assert.equal(checkConfig(c, NUMBERS), null);
  const timed = Object.entries(NUMBERS).filter(([, e]) => e.conv === "secTicks" || e.conv === "secMs");
  assert.ok(timed.length >= 10);
  for (const [k, e] of timed)
    assert.equal(CONV[e.conv](e.at.split(".").reduce((n, s) => n[s], c), c.base, c), 2 * DEFAULTS[k], k);
  for (const [k, e] of Object.entries(NUMBERS).filter(([, e]) => e.conv !== "secTicks" && e.conv !== "secMs"))
    assert.equal(CONV[e.conv](e.at.split(".").reduce((n, s) => n[s], c), c.base, c), DEFAULTS[k], k + " unchanged");
});

test("checkConfig refuses unknown, missing, non-number, bad base and out-of-range values", () => {
  const cases = [
    [(c) => setAt(c, "ghosts.ambush.x", 1), /unknown ghosts\.ambush\.x/],
    [(c) => delAt(c, "ghosts.ambush.triggerRange"), /missing ghosts\.ambush\.triggerRange/],
    [(c) => setAt(c, "ghosts.speed.base", "604"), /ghosts\.speed\.base must be a number/],
    [(c) => setAt(c, "ghosts.speed.base", -1), /ghosts\.speed\.base must be a number/],
    [(c) => setAt(c, "base.second", 0), /base\.second/],
    [(c) => setAt(c, "siege.needPct", 101), /siege\.needPct out of range/],
  ];
  for (const [mut, re] of cases) {
    const c = clone(CONFIG);
    mut(c);
    const why = checkConfig(c, NUMBERS);
    assert.equal(typeof why, "string", String(re));
    assert.match(why, re);
  }
});
