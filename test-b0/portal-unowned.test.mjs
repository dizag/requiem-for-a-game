// portal-unowned.test.mjs — owner 2026-12-05: no other maze before I have
// taken my first. With owned === false every exit is closed: the foreign,
// empty and even "mine" answers all wrap (portalWrap), no panel, no join.
// owned true (or absent, older readouts) keeps the dispatch on to.whose.
import { test } from "node:test";
import assert from "node:assert/strict";
import WORLD from "../src/config/world.json" with { type: "json" };
import { createPortalController } from "../src/app/portal/controller.js";

const HERE = "MAZE-AAAAAAAA", HOME = "MAZE-HHHHHHHH";
const flush = () => new Promise((r) => setTimeout(r, 0));
const frameOf = (net, owned) => ({ net, code: HERE, home: HOME, owned, seat: 0, opened: true,
                                   parked: { 0: "E" }, score: 0, dead: false });

function run(answer, owned){
  const net = { beyond: () => Promise.resolve(answer), earned: () => true, ownerCmd: () => true };
  const shown = [], cmds = [], joins = [];
  const view = { choice: (m) => shown.push(m), pay: (m) => shown.push(m), notice: (m) => shown.push(m),
                 hide(){}, note(){}, unnote(){} };
  const app = { cmd: (c) => { cmds.push(c.k); return 1; }, close: () => Promise.resolve(),
                join: (to) => { joins.push(to.code); return Promise.resolve({}); },
                home: () => Promise.resolve(), ownerNet: () => net };
  const ctl = createPortalController({ view, app, world: WORLD });
  return { ctl, net, shown, cmds, joins };
}

const ANSWERS = {
  foreign: { code: "MAZE-FFFFFFFF", map: "m", x: 1, y: 0, whose: "foreign", label: "ann", fee: 100, you: 250 },
  empty:   { code: "MAZE-EEEEEEEE", map: "m", x: 1, y: 0, whose: "empty" },
  mine:    { code: "MAZE-MMMMMMMM", map: "m", x: 1, y: 0, whose: "mine" },
};

for (const [whose, to] of Object.entries(ANSWERS)){
  test(`not owned yet: a ${whose} neighbour is closed -> portalWrap, no panel`, async () => {
    const f = run(to, false);
    f.ctl.frame(frameOf(f.net, false));
    await flush();
    f.ctl.frame(frameOf(f.net, false));
    assert.deepEqual(f.cmds, ["portalWrap"]);
    assert.deepEqual(f.shown, []);
    assert.deepEqual(f.joins, []);
  });
}

test("owned: a foreign neighbour still opens the choice", async () => {
  const f = run(ANSWERS.foreign, true);
  f.ctl.frame(frameOf(f.net, true));
  await flush();
  assert.equal(f.shown.length, 1);
  assert.deepEqual(f.cmds, []);
});
