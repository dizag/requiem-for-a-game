// death-banner.test.mjs — B0 T15 fix: the English death banner names the
// killer. A net loop (fake net, my seat 1 of 2) steps a PvP energizer kill
// through onTick: hero 0 on an energizer touches hero 1 (me). The core marks
// the victim with deadTo {key: "by.heroPowered", n: 1}; the banner the renderer gets (and
// the harness's DEATH_TXT, = deathNow().text) must read "by P1", in English.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createLoop } from "../src/app/loop.js";
import { setLang } from "../src/lang/index.js";

const Core = await import("../src/core/index.js");

// a loop (fake net, my seat 1 of 2) whose hero 1 (me) was just killed by
// hero 0 on an energizer; returns {loop, last()} after one frame
async function pvpKill(){
  let tickCb = null, last = null;
  const fakeNet = {
    onTick(cb) { tickCb = cb; }, onResume() {},
    open: async () => ({ seat: 1, N: 2, seed: 9 }),
    advance() { return 0; }, pump() { return 0; }, startNow() {},
    sendCode() { return true; }, sendCmd() { return false; }, sendOutcome() { return false; }, sendCmdAs() { return false; }, onCarry() {},
    status: () => ({ msg: "PLAYING", dead: false, watch: false, owned: false, seat: 1 }),
    close: async () => {},
  };
  const loop = createLoop({ core: Core, net: fakeNet, inputs: [],
                            render: { mount() {}, dispose() {}, frame(v) { last = v; } },
                            hud: { update() {}, dispose() {} },
                            room: { code: "T@2", opts: { create: true } } });
  await loop.start({ frames: false });
  const w = loop.world();
  assert.equal(loop.seat(), 1);
  assert.equal(w.state, "play");
  assert.equal(loop.deathNow(), null, "alive: no banner");
  assert.equal(w.heroes[1].deadTo, null, "no killer yet: deadTo is null");
  // the pvp-kill gate's injection: me (hero 1) on top of hero 0, hero 0 powered
  const a = w.heroes[0], v = w.heroes[1];
  v.x = a.x; v.y = a.y; a.pow = 8000;
  for (let t = 0; t < 5 && v.alive; t++) tickCb(w.tick, [0, 0], [], [], false);
  assert.equal(v.alive, false, "the touch killed me");
  assert.deepEqual(v.deadTo, { key: "by.heroPowered", n: 1 }, "the core's marker: a language key");
  loop.frame(16);
  return { loop, last: () => last };
}

test("a PvP energizer kill: the banner reads 'YOU DIED · by P1 on an energizer', no core marker", async () => {
  setLang("en");
  const { loop, last: lastView } = await pvpKill();
  const last = lastView();
  const d = loop.deathNow();
  assert.ok(d, "dead in a running round: a banner");
  assert.match(d.text, /^YOU DIED · by P1 on an energizer · leaving in \d s$/);
  assert.equal(last.deathText, d.text, "the renderer shows the same text");
  assert.doesNotMatch(d.text, /[Ѐ-ӿ]/, "no Cyrillic on screen");
  loop.stop();
});

test("the death banner goes through the language file (bg)", async () => {
  setLang("bg");
  try {
    const { loop, last } = await pvpKill();
    const d = loop.deathNow();
    assert.match(d.text, /^ЗАГИБНАХТЕ · от П1 с енерджър · излизане след \d с$/);
    assert.equal(last().deathText, d.text);
    loop.stop();
  } finally { setLang("en"); }
});
