// core-hp.test.mjs — artifacts Task 2: a hero's life points (h.hp) and
// w.hurtHero(h, amount, source, by) -> "none" | "hurt" | "died" (spec §6.5).
// The shield windows (shieldOn) block first, then the lifecycle's hero.hurt
// rows take what they can, then the source's kill rule or hp at 0 kill
// through w.killHeroes (so a rescue still spares).
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("./fixtures/core.mjs");
const { SIEGE_SEATS } = await import("../src/plugins/siege/index.js");

const HP = 5;

// a started classic world, ghosts kept away
function world(opts = {}){
  const w = Core.createWorld({ seed: 3, ...opts });
  w.start(); w.stepTick();
  for (const g of w.ghosts) g.rest = 1e9;
  w.spawnQueue = [];
  return w;
}

// a test plugin whose hero.hurt row takes the whole amount (answers 0 left)
const ABSORB = { id: "hurt-probe", version: 1, layers: [], kinds: [], templates: [], hooks: {},
                 tables: { states: { probeAbsorb: ["probeHero0"] },
                           lifecycle: { probeAbsorb: { hero: { hurt: [["probeTakeAll"]] } } } },
                 methods: { probeTakeAll: () => 0 },
                 checks: { probeHero0: (w, s) => !!s && !!s.hero && s.hero.id === 0 } };

test("new hero has hp 5", () => {
  const w = Core.createWorld({ seed: 3 });
  for (const h of w.heroes) assert.equal(h.hp, HP);
});

test("hp enters tickHash", () => {
  const w = world();
  const before = w.tickHash();
  w.heroes[0].hp = 4;
  assert.notEqual(w.tickHash(), before);
});

test("shot takes hp", () => {
  const w = world();
  const h = w.heroes[0];
  assert.equal(w.hurtHero(h, 2, "shot", null), "hurt");
  assert.equal(h.hp, 3);
  assert.equal(h.alive, true);
});

test("shot at last hp kills", () => {
  const w = world();
  const h = w.heroes[0];
  h.hp = 1;
  assert.equal(w.hurtHero(h, 1, "shot", null), "died");
  assert.equal(h.alive, false);
});

test("bomb kills at full hp", () => {
  const w = world();
  const h = w.heroes[0];
  assert.equal(h.hp, HP);
  assert.equal(w.hurtHero(h, 2, "bomb", null), "died");
  assert.equal(h.alive, false);
});

test("bomb with BOMB_KILLS 0 takes hp", () => {
  const w = world({ numbers: { BOMB_KILLS: 0 } });
  const h = w.heroes[0];
  assert.equal(w.hurtHero(h, 2, "bomb", null), "hurt");
  assert.equal(h.hp, 3);
});

test("safe window blocks", () => {
  const w = world();
  const h = w.heroes[0];
  w.layerState.mission.safe[h.id] = w.tick + 10;
  assert.equal(w.hurtHero(h, 2, "bomb", null), "none");
  assert.equal(h.alive, true);
  assert.equal(h.hp, HP);
});

test("hurt row absorbs", () => {
  const w = world({ nHeroes: 2, plugins: [...Core.STD_PLUGINS, ABSORB] });
  const [h0, h1] = [w.heroes[0], w.heroes[1]];
  assert.equal(w.hurtHero(h0, 2, "bomb", null), "none");
  assert.equal(h0.alive, true);
  assert.equal(h0.hp, HP);
  // no row for hero 1: the full amount is left over
  {
    assert.equal(w.hurtHero(h1, 2, "shot", null), "hurt");
    assert.equal(h1.hp, 3);
  }
});

test("rescue spares: hurt, hp back to the start", () => {
  const w = world();
  const h = w.heroes[0];
  // artifacts T9: the kit carries the hp (a missing one is HERO_HP)
  assert.equal(w.applyCmd(0, { k: "kit", seat: 0, pack: [], hp: 1, rescue: 1 }), true);
  assert.equal(h.hp, 1);
  assert.equal(w.hurtHero(h, 1, "shot", null), "hurt");
  assert.equal(h.alive, true);
  assert.equal(h.hp, HP);
});

test("revive restores hp", () => {
  const w = Core.createWorld({ seed: 3, mode: "conquest" });
  w.start(); w.stepTick();
  for (const h of w.heroes) h.hp = 2;
  for (const h of w.cq.start.he) h.hp = 2;
  w.machine.value("lifecycle", "world", "reset", w, w);
  for (const h of w.heroes) assert.equal(h.hp, HP);
});

test("reseat restores hp", () => {
  const O = Core.onMap("test:gen9-50x70");
  const G = O.createWorld({ seed: 9, mode: "conquest" }).cq.start.n0;
  const w = O.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: SIEGE_SEATS, ghosts: G });
  const h = w.heroes[1];
  h.alive = false; h.hp = 1;
  w.applySys(1, { k: "in" });
  assert.equal(h.alive, true);
  assert.equal(h.hp, HP);
});

test("death resets hp: a seatFree in/back brings the hero back whole", () => {
  for (const k of ["in", "back"]){
    const w = world({ nHeroes: 2 });
    const h = w.heroes[1];
    h.hp = 1;
    assert.equal(w.hurtHero(h, 1, "shot", null), "died");
    assert.equal(h.alive, false);
    assert.equal(h.hp, HP, "reset at death");
    w.applySys(1, { k });
    assert.equal(h.alive, true, k);
    assert.equal(h.hp, HP, k);
  }
});

test("a dead hero takes nothing: no second death", () => {
  const w = world({ nHeroes: 2 });
  const h = w.heroes[1];
  let deaths = 0;
  const die = w.killHeroes;
  w.killHeroes = (all, cool) => { deaths++; return die(all, cool); };
  assert.equal(w.hurtHero(h, 2, "bomb", null), "died");
  const hash = w.tickHash();
  assert.equal(w.hurtHero(h, 2, "bomb", null), "none");
  assert.equal(w.hurtHero(h, 1, "shot", null), "none");
  assert.equal(deaths, 1);
  assert.equal(w.tickHash(), hash);
});

test("unknown source throws", () => {
  const w = world();
  assert.throws(() => w.hurtHero(w.heroes[0], 1, "laser", null), /hurtHero: unknown source laser/);
  assert.equal(w.heroes[0].hp, HP);
});

test("snapshot round-trip keeps hp", () => {
  const a = world();
  a.heroes[0].hp = 3;
  const s = a.serialize();
  assert.equal(JSON.parse(s).v, 3);
  const b = Core.createWorld({ seed: 3 });
  b.restore(s);
  assert.equal(b.heroes[0].hp, 3);
  assert.equal(b.tickHash(), a.tickHash());
});
