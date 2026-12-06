// siege-win.test.mjs — siege Task 17 (spec §2.4, §2.6.3, §7.1 "Победа",
// "Край на нападението"). At the start of each owned play tick:
//   win  an alive foreign hero with eaten >= need (NEED_PCT of the maze's
//        dots) and all four flags its own takes the maze: ownerSeat = its
//        seat, every ghost template null, every counter 0, w.msg
//        "siege.mazeTaken", w.out {k:"owner", seat} (once). The old owner,
//        if inside, is foreign from then on.
//   end  a siege was on (an attacker came in) and no foreign hero is alive:
//        every dot back, dotBack empty, every tower energizer there, all
//        flags the owner's. Once, on the transition: peace ticks do nothing.
// Heroes and ghosts move through the real sim (stepTick, killCheck); seats
// come in and go out through w.applySys as the net does.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = (await import("./fixtures/core.mjs")).onMap("test:gen9-50x70"); // the siege setups: the old seed-9 maze as a map
const Siege = await import("../src/plugins/siege/index.js");
const { SIEGE_SEATS, NEED_PCT, DOT_BACK, TOWER_BACK, siegeOn } = Siege;

const SEED = 9;
const OWNER = 0, FOE = 3, OTHER = 5;
const N = 0, E = 1;                             // DIRS indices

function ownedWorld(seed = SEED, numbers = { NEED_PCT: 75 }){
  const G = Core.createWorld({ seed, mode: "conquest" }).cq.start.n0;
  // the dots rule is tested at its old 75% (owner 2026-12-06: the default
  // is 0 = the flags alone; the number stays for later)
  const w = Core.createWorld({ seed, mode: "conquest", owned: true,
    nHeroes: SIEGE_SEATS, ghosts: G, numbers });
  for (const h of w.heroes) h.alive = false;    // nobody in until a test says so
  for (const g of w.ghosts) g.rest = 1e9;       // ghosts stay where they are
  return w;
}

const s = w => w.layerState.siege;
const towerKeys = w => w.layerState.towers.list.map(t => t.key);

// a straight east-west corridor away from the ghosts, heroes and towers
function corridor(w, len = 7){
  const far = (x, y) => w.ghosts.every(g =>
    Math.abs(g.x / w.SCALE - x) + Math.abs(g.y / w.SCALE - y) > 6) &&
    w.heroes.every(h => Math.abs(h.x / w.SCALE - x) + Math.abs(h.y / w.SCALE - y) > 6);
  const tw = towerKeys(w);
  const ok = (x, y) => w.cell(x, y) && !w.cell(x, y - 1) && !w.cell(x, y + 1) &&
    far(x, y) && !tw.includes(x * 1000 + y) && !w.energ.has(x * 1000 + y);
  for (let y = 1; y < 200; y++)
    for (let x = 1, st = -1; x < 200; x++){
      if (ok(x, y)){ if (st < 0) st = x; if (x - st + 1 >= len) return [st, y]; }
      else st = -1;
    }
  throw new Error("no corridor");
}

// hero `seat` (already alive) onto the centre of cell `key`, heading into an
// open neighbour, one tick: decideHero runs at that centre first
function visit(w, seat, key){
  const h = w.heroes[seat];
  const x = (key / 1000) | 0, y = key % 1000;
  h.moving = true; h.x = x * w.SCALE; h.y = y * w.SCALE;
  const d = w.DIRS.findIndex(([dx, dy]) => w.cell(x + dx, y + dy));
  h.h = d; h.want = d;
  w.stepTick();
  return h;
}

// a hero standing still (facing a wall) at (x, y)
function stand(w, seat, x, y){
  const p = w.heroes[seat];
  w.setPos(seat, x, y, N);
  p.moving = false;
  return p;
}

// FOE comes in (the siege starts), then eats one real dot (eaten 1)
function attack(w){
  w.applySys(FOE, { k: "in" });
  const k = w.cq.start.dots.find(d => w.dots.has(d));
  visit(w, FOE, k);
  assert.equal(s(w).eaten[FOE], 1);
  return k;
}

// FOE is one dot short of `eaten`, holds `flags`, then eats a real dot
function eatTo(w, eaten, flags){
  attack(w);
  s(w).eaten[FOE] = eaten - 1;
  s(w).flags = flags.slice();
  const k = w.cq.start.dots.find(d => w.dots.has(d));
  visit(w, FOE, k);
  assert.equal(s(w).eaten[FOE], eaten);
}

const outsOf = w => (w.out || []).filter(e => e.k === "owner");

test("win at 75% and 4 towers", () => {
  const w = ownedWorld();
  const need = s(w).need;
  assert.equal(NEED_PCT, 0, "the default: the flags alone (owner 2026-12-06)");
  assert.equal(need, Math.ceil(75 * w.cq.start.dots.length / 100));
  eatTo(w, need, [FOE, FOE, FOE, FOE]);
  assert.equal(w.ownerSeat, OWNER, "decided at the start of the next tick");
  w.stepTick();
  assert.equal(w.ownerSeat, FOE);
  assert.equal(w.msg, "siege.mazeTaken");
  assert.equal(w.msgArgs, null);
  assert.deepEqual(outsOf(w), [{ k: "owner", seat: FOE }]);
  assert.equal(w.mode, "owned");
  assert.equal(w.state, "play", "the maze goes on");
  // once: the next tick emits nothing
  w.stepTick();
  assert.deepEqual(outsOf(w), []);
  assert.equal(w.ownerSeat, FOE);
});

test("the default (needPct 0): every flag alone takes the maze, no dot eaten", () => {
  const w = ownedWorld(SEED, {});
  assert.equal(s(w).need, 0);
  attack(w); s(w).flags = [FOE, FOE, FOE, FOE];
  w.stepTick();
  assert.equal(w.ownerSeat, FOE);
  assert.deepEqual(outsOf(w), [{ k: "owner", seat: FOE }]);
  const v = ownedWorld(SEED, {});
  attack(v); s(v).flags = [FOE, FOE, FOE, OWNER];
  v.stepTick();
  assert.equal(v.ownerSeat, OWNER, "3 flags of 4 do not take it");
});

test("no win at 74%", () => {
  const w = ownedWorld();
  const n74 = Math.floor(74 * w.cq.start.dots.length / 100);
  assert.ok(n74 < s(w).need);
  eatTo(w, s(w).need - 1, [FOE, FOE, FOE, FOE]);
  for (let t = 0; t < 3; t++){
    w.stepTick();
    assert.equal(w.ownerSeat, OWNER);
    assert.deepEqual(outsOf(w), []);
  }
  assert.notEqual(w.msg, "siege.mazeTaken");
});

test("no win at 3 towers", () => {
  for (const other of [OWNER, -1, OTHER]){
    const w = ownedWorld();
    eatTo(w, s(w).need + 5, [FOE, FOE, other, FOE]);
    for (let t = 0; t < 3; t++){
      w.stepTick();
      assert.equal(w.ownerSeat, OWNER, "flags " + s(w).flags);
      assert.deepEqual(outsOf(w), []);
    }
  }
});

test("handover clears tpl and sets ownerSeat", () => {
  const w = ownedWorld();
  assert.equal(w.applyCmd(OWNER, { k: "tpl", ghost: 0, kind: "ghost.patrol",
    region: [0, 0, w.COLS - 1, w.ROWS - 1], onDetect: "passive", range: 3 }), true);
  assert.notEqual(w.tpl[0], null);
  const nTpl = w.tpl.length;
  // a second attacker with a counter of its own
  w.applySys(OTHER, { k: "in" });
  s(w).eaten[OTHER] = 7;
  const need = s(w).need;
  eatTo(w, need, [FOE, FOE, FOE, FOE]);
  const back = s(w).dotBack.map(e => e.slice());
  w.stepTick();
  assert.equal(w.ownerSeat, FOE);
  assert.equal(w.tpl.length, nTpl);
  assert.ok(w.tpl.every(p => p === null), "every template null");
  assert.deepEqual(s(w).eaten, new Array(SIEGE_SEATS).fill(0));
  assert.deepEqual(s(w).flags, [FOE, FOE, FOE, FOE], "the flags are the new owner's");
  assert.equal(s(w).need, need, "need is the maze's, not the owner's");
  // OTHER is still in: the siege goes on against the new owner (no restore)
  assert.equal(siegeOn(w), true);
  assert.equal(s(w).on, 1);
  assert.deepEqual(s(w).dotBack, back);
  // the old owner may no longer command; the new one may
  assert.equal(w.applyCmd(OWNER, { k: "tplClear", ghost: 0 }), false);
  assert.equal(w.applyCmd(FOE, { k: "tplClear", ghost: 0 }), true);

  // the winner was the last attacker: the handover ends the siege, and the
  // maze goes back whole to the new owner
  const w2 = ownedWorld();
  eatTo(w2, s(w2).need, [FOE, FOE, FOE, FOE]);
  w2.stepTick();
  assert.equal(w2.ownerSeat, FOE);
  assert.equal(siegeOn(w2), false);
  assert.equal(s(w2).on, 0);
  assert.deepEqual([...w2.dots].sort(), [...w2.cq.start.dots].sort());
  assert.deepEqual(s(w2).dotBack, []);
  assert.deepEqual(s(w2).flags, [FOE, FOE, FOE, FOE]);
});

test("old owner inside becomes foreign", () => {
  const w = ownedWorld();
  const [x, y] = corridor(w);
  const o = w.heroes[OWNER];
  o.alive = true;
  stand(w, OWNER, x, y);
  eatTo(w, s(w).need, [FOE, FOE, FOE, FOE]);
  assert.equal(o.alive, true);
  w.stepTick();
  assert.equal(w.ownerSeat, FOE);
  assert.equal(siegeOn(w), true, "the old owner is a foreign hero now");
  assert.equal(s(w).on, 1, "the siege goes on");
  assert.deepEqual(s(w).flags, [FOE, FOE, FOE, FOE]);
  // a normal ghost kills it now (ghostKillsForeign), where it blocked before
  w.ghostSet(0, x, y, E, 1e9);
  stand(w, OWNER, x, y);
  w.heroes[FOE].moving = true;                  // a mover: ghosts and kills run
  w.stepTick();
  assert.equal(o.alive, false, "the old owner is eaten by a ghost");
  // the old owner's "in" is an attacker's entry now (eaten counter, shield)
  w.applySys(OWNER, { k: "in" });
  assert.equal(o.alive, true);
  assert.equal(s(w).shield[OWNER] > w.tick, true);
});

test("end of siege restores full maze", () => {
  const w = ownedWorld();
  const k0 = attack(w);
  const k1 = w.cq.start.dots.find(d => w.dots.has(d) && d !== k0);
  visit(w, FOE, k1);
  const tk = towerKeys(w)[2];
  visit(w, FOE, tk);
  s(w).flags[0] = -1;
  assert.equal(w.dots.has(k0), false);
  assert.equal(s(w).dotBack.length, 2);
  assert.notEqual(s(w).towerBack[2], -1);
  assert.deepEqual(s(w).flags, [-1, OWNER, FOE, OWNER]);
  assert.equal(s(w).on, 1);
  // the last attacker leaves: the next tick the maze is whole again
  w.applySys(FOE, { k: "out" });
  assert.equal(siegeOn(w), false);
  w.stepTick();
  assert.equal(s(w).on, 0);
  assert.deepEqual([...w.dots].sort(), [...w.cq.start.dots].sort());
  assert.equal(w.dots.size, w.cq.start.dots.length);
  assert.deepEqual(s(w).dotBack, []);
  assert.deepEqual(s(w).towerBack, [-1, -1, -1, -1]);
  assert.deepEqual(s(w).flags, [OWNER, OWNER, OWNER, OWNER]);
  assert.equal(w.energ.has(tk), false, "the tower energizer lives in the layer");

  // once, on the transition: in peace the owner's dot comes back by dotBack
  const o = w.heroes[OWNER];
  o.alive = true;
  const t0 = w.tick;
  visit(w, OWNER, k0);
  assert.equal(w.dots.has(k0), false);
  for (let t = 0; t < 5; t++) w.stepTick();
  assert.equal(w.dots.has(k0), false, "a peace tick restores nothing");
  assert.deepEqual(s(w).dotBack, [[k0, t0 + DOT_BACK]]);

  // ended by a death in the table too: the attacker eaten by a ghost
  const w2 = ownedWorld();
  attack(w2);
  visit(w2, FOE, towerKeys(w2)[1]);
  assert.equal(s(w2).towerBack[1] > w2.tick, true);
  assert.equal(s(w2).towerBack[1] <= w2.tick + TOWER_BACK, true);
  const [x, y] = corridor(w2);
  w2.setPos(FOE, x, y, E);
  w2.heroes[FOE].pow = 0;
  s(w2).shield[FOE] = 0;
  w2.ghostSet(0, x + 1, y, E, 1e9);
  for (let t = 0; t < 10 && w2.heroes[FOE].alive; t++) w2.stepTick();
  assert.equal(w2.heroes[FOE].alive, false, "eaten by a ghost");
  w2.stepTick();
  assert.equal(s(w2).on, 0);
  assert.deepEqual(s(w2).towerBack, [-1, -1, -1, -1]);
  assert.deepEqual(s(w2).flags, [OWNER, OWNER, OWNER, OWNER]);
  assert.equal(w2.dots.size, w2.cq.start.dots.length);
});

// a scripted siege: two attackers in, one wins, the other leaves (the end)
function script(w, log){
  w.applySys(OTHER, { k: "in" });
  eatTo(w, s(w).need, [FOE, FOE, FOE, FOE]);
  for (let t = 0; t < 30; t++){
    if (t === 10) w.applySys(OTHER, { k: "out" });
    w.stepTick([0, 0, 0, t % 3 ? 0 : 2, 0, t % 4 ? 0 : 1]);
    log.push([w.tick, w.wireHash(), w.ownerSeat, JSON.stringify(w.out)]);
  }
}

test("same input twice gives same wireHash", () => {
  const a = ownedWorld(), b = ownedWorld();
  const la = [], lb = [];
  script(a, la);
  script(b, lb);
  assert.deepEqual(lb, la);
  assert.equal(a.ownerSeat, FOE);
  assert.equal(la.filter(e => e[3].includes('"owner"')).length, 1, "{k:owner} once");
  assert.equal(s(a).on, 0, "the siege ended");
  // the layer's `on` rides the wire hash
  const h = a.wireHash();
  s(a).on = 1;
  assert.notEqual(a.wireHash(), h);
});

test("serialize mid-siege then restore continues identically", () => {
  const a = ownedWorld();
  a.applySys(OTHER, { k: "in" });
  eatTo(a, s(a).need - 1, [FOE, FOE, FOE, -1]);
  assert.equal(s(a).on, 1);
  const b = ownedWorld();
  b.restore(a.serialize());
  assert.equal(b.wireHash(), a.wireHash());
  assert.deepEqual(s(b), s(a));
  // the rest of the siege on both: FOE takes the last flag and a dot (the
  // win), OTHER leaves (the end)
  const tk = towerKeys(a)[3];
  for (const w of [a, b]){
    visit(w, FOE, tk);
    const k = w.cq.start.dots.find(d => w.dots.has(d));
    visit(w, FOE, k);
  }
  const ha = [], hb = [];
  for (let t = 0; t < 12; t++){
    if (t === 4){ a.applySys(OTHER, { k: "out" }); b.applySys(OTHER, { k: "out" }); }
    a.stepTick(); b.stepTick();
    ha.push([a.wireHash(), JSON.stringify(a.out)]);
    hb.push([b.wireHash(), JSON.stringify(b.out)]);
  }
  assert.deepEqual(hb, ha);
  assert.equal(a.ownerSeat, FOE);
  assert.equal(s(a).on, 0);
  assert.equal(b.serialize(), a.serialize());
});

// ---- review I2: the tower count is the map's (its T cells), not 4 --------

// the test map with one T made an energizer (3 towers), or with the first
// reachable start dot made a T (5 towers); `;` lines are comments
const COMMENT = ";";
function withTowers(n){
  const rows = Core.MAP.split("\n");
  const map = rows.flatMap((r, i) => (r.startsWith(COMMENT) ? [] : [i]));
  const put = (x, y, ch) => { const i = map[y]; rows[i] = rows[i].slice(0, x) + ch + rows[i].slice(x + 1); };
  const w = ownedWorld();
  const tw = towerKeys(w);
  const SWAP = {
    3: () => put((tw[3] / 1000) | 0, tw[3] % 1000, "o"),
    5: () => { const k = w.cq.start.dots[0]; put((k / 1000) | 0, k % 1000, "T"); },
  };
  SWAP[n]();
  return rows.join("\n");
}
function ownedOn(layout){
  const G = Core.createWorld({ seed: SEED, mode: "conquest", layout }).cq.start.n0;
  const w = Core.createWorld({ seed: SEED, mode: "conquest", owned: true, layout,
    nHeroes: SIEGE_SEATS, ghosts: G });
  for (const h of w.heroes) h.alive = false;
  for (const g of w.ghosts) g.rest = 1e9;
  return w;
}

for (const n of [3, 5]){
  test("a map with " + n + " towers: " + n + " flags, every one captured, won, restored", () => {
    const layout = withTowers(n);
    const a = ownedOn(layout);
    assert.equal(towerKeys(a).length, n);
    assert.deepEqual(s(a).flags, new Array(n).fill(OWNER));
    assert.deepEqual(s(a).towerBack, new Array(n).fill(-1));
    // the last tower's flag is a real flag: FOE plants it, the list keeps n
    attack(a);
    visit(a, FOE, towerKeys(a)[n - 1]);
    assert.equal(s(a).flags[n - 1], FOE);
    assert.equal(s(a).flags.length, n);
    // a snapshot of an n-tower siege restores (the check counts n)
    const b = ownedOn(layout);
    b.restore(a.serialize());
    assert.deepEqual(s(b), s(a));
    assert.equal(b.wireHash(), a.wireHash());
    // n - 1 flags are not enough; all n (and the dots) win
    const k = () => a.cq.start.dots.find(d => a.dots.has(d));
    s(a).eaten[FOE] = s(a).need - 1;
    s(a).flags = [...new Array(n - 1).fill(FOE), OWNER];
    visit(a, FOE, k());
    a.stepTick();
    assert.equal(a.ownerSeat, OWNER, "won without every flag");
    s(a).flags = new Array(n).fill(FOE);
    a.stepTick();
    assert.equal(a.ownerSeat, FOE);
  });
}

test("a snapshot whose flag count is not the map's tower count is refused", () => {
  const a = ownedOn(withTowers(3)), b = ownedWorld();
  assert.throws(() => b.restore(a.serialize()), /restore: invalid layer siege/);
});

// owner 2026-12-06: the owner dies while a foreigner holds even one flag —
// the maze is the flag holder's (most flags; a tie goes to the lowest seat).
// No foreign flag: the owner keeps it.
test("owner dies with a foreign flag: the maze goes to the flag holder", () => {
  const ownerIn = (w) => { w.applySys(OWNER, { k: "in" }); assert.equal(w.heroes[OWNER].alive, true); };
  const w = ownedWorld(SEED, {});
  ownerIn(w); attack(w);
  s(w).flags = [FOE, OWNER, OWNER, OWNER];
  w.out.length = 0;
  w.killHeroes([{ h: w.heroes[OWNER], by: "ghost" }], false);
  assert.equal(w.ownerSeat, FOE);
  assert.deepEqual(w.out.filter(o => o.k === "owner"), [{ k: "owner", seat: FOE }]);
  assert.ok(w.tpl.every(p => p === null));

  // no foreign flag: nothing changes hands
  const w2 = ownedWorld(SEED, {});
  ownerIn(w2); attack(w2);
  s(w2).flags = [OWNER, OWNER, OWNER, OWNER];
  w2.killHeroes([{ h: w2.heroes[OWNER], by: "ghost" }], false);
  assert.equal(w2.ownerSeat, OWNER);

  // a tie: the lowest seat
  const w3 = ownedWorld(SEED, {});
  ownerIn(w3); attack(w3);
  w3.applySys(OTHER, { k: "in" });
  s(w3).flags = [OTHER, FOE, OTHER, FOE];
  w3.killHeroes([{ h: w3.heroes[OWNER], by: "ghost" }], false);
  assert.equal(w3.ownerSeat, FOE);
});
