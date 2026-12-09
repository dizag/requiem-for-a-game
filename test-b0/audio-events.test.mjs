import { test } from "node:test";
import assert from "node:assert/strict";
import { createViewEvents } from "../src/app/audio/view-events.js";
import { createSounds } from "../src/app/audio/cue-map.js";
import { tapLog, tapPanel, eventOfLog, eventOfIntent } from "../src/app/audio/taps.js";
import { createSoundToggle } from "../src/app/audio/toggle.js";
import { masterMute } from "../src/app/settings/master-mute.js";
import { createAudioWiring } from "../src/app/audio/wiring.js";
import { ordersOf } from "../src/app/audio/orders-of.js";
import { CUES } from "../src/adapters/audio-webaudio/cue-table.js";

const V = (o = {}) => ({
  tick: 1, state: "play", mode: "owned", cols: 5, rows: 5, me: 0, watching: null, net: null,
  dots: [1, 2, 3], dots0: 3, energ: [9], ghosts: [{ eaten: false }, { eaten: false }],
  heroes: [{ alive: true, pow: 0, score: 0 }], ...o,
});
const heroes = (h) => [{ alive: true, pow: 0, score: 0, ...h }];
function run(frames){
  const out = [], ev = createViewEvents((n) => out.push(n));
  for (const [v, info] of frames) ev.view(v, info);
  return out;
}

test("a dot eaten (fewer dots, my score up) is a pellet", () => {
  assert.deepEqual(run([[V()], [V({ tick: 2, dots: [1, 2], heroes: heroes({ score: 10 }) })]]), ["pellet"]);
});
test("dots another hero eats are not mine: no sound without my score", () => {
  assert.deepEqual(run([[V()], [V({ tick: 2, dots: [1, 2] })]]), []);
});
test("power time starting is a power cue", () => {
  assert.deepEqual(run([[V()], [V({ tick: 2, heroes: heroes({ pow: 5000, score: 50 }) })]]), ["power"]);
});
test("a ghost eaten for points", () => {
  const g = [{ eaten: true }, { eaten: false }];
  assert.deepEqual(run([[V()], [V({ tick: 2, ghosts: g, heroes: heroes({ score: 200 }) })]]), ["ghostEaten"]);
});
test("my death in play; not while parked away, not for a watcher", () => {
  const dead = V({ tick: 2, heroes: heroes({ alive: false }) });
  assert.deepEqual(run([[V()], [dead]]), ["died"]);
  assert.deepEqual(run([[V()], [dead, { away: true }]]), []);
  assert.deepEqual(run([[V({ watching: 0 })], [{ ...dead, watching: 0 }]]), []);
});
test("a classic maze cleared once; a conquest win is the relay's word, not this", () => {
  assert.deepEqual(run([[V({ mode: "classic" })], [V({ mode: "classic", tick: 2, state: "win" })]]), ["cleared"]);
  assert.deepEqual(run([[V()], [V({ tick: 2, state: "win" })]]), []);
});
test("a new game (other size or seat, older tick) starts anew: entering a maze is silent", () => {
  const first = V({ tick: 50 });
  const other = V({ tick: 3, cols: 9, dots: [1], heroes: heroes({ score: 99, pow: 99 }) });
  assert.deepEqual(run([[first], [other]]), []);
  assert.deepEqual(run([[V({ tick: 9 })], [V({ tick: 2, dots: [1], heroes: heroes({ score: 10 }) })]]), []);
});
test("a new ambush or flee event of the ghosts sounds once, the ones already live do not", () => {
  const o1 = [{ id: 1, kind: "ambush" }];
  const o2 = [...o1, { id: 2, kind: "flee" }];
  const o3 = [...o2, { id: 3, kind: "other" }];
  const f = (tick, orders) => [V({ tick }), { orders }];
  assert.deepEqual(run([f(1, o1), f(2, o1), f(3, o2), f(4, o2), f(5, o3)]), ["flee"]);
  assert.deepEqual(run([f(1, []), f(2, o1)]), ["ambush"]);
});
test("frames with no change and a bad View are silent", () => {
  assert.deepEqual(run([[V()], [V()], [null], [{}]]), []);
});

test("ordersOf reads the ghosts' events and nothing else; no layer = none", () => {
  assert.deepEqual(ordersOf({ layerState: { orders: { e: [{ id: 1, kind: "ambush", by: 2, hero: 0, t0: 5 }] } } }), [{ id: 1, kind: "ambush" }]);
  assert.deepEqual(ordersOf({ layerState: {} }), []);
  assert.deepEqual(ordersOf(null), []);
});

test("every event has a cue that exists in the cue table; the dispatch ignores unknown names", () => {
  const played = [];
  const s = createSounds({ cue: (n) => played.push(n) });
  for (const name of s.names()) s.event(name);
  for (const c of played) assert.ok(Object.hasOwn(CUES, c), c);
  for (const need of ["pellet", "power", "ghostEaten", "died", "ambush", "flee", "conquered", "lost", "order"])
    assert.ok(s.names().includes(need), need);
  played.length = 0;
  s.event("nope"); s.event("toString");
  assert.deepEqual(played, []);
});
test("dots sound in turn, two notes", () => {
  const played = [], s = createSounds({ cue: (n) => played.push(n) });
  s.event("pellet"); s.event("pellet"); s.event("pellet");
  assert.deepEqual(played, ["pelletA", "pelletB", "pelletA"]);
});

test("log lines and command intents name their events", () => {
  assert.equal(eventOfLog("log.mazeTaken"), "conquered");
  assert.equal(eventOfLog("log.mazeLost"), "lost");
  assert.equal(eventOfLog("log.dots"), null);
  assert.equal(eventOfLog("hasOwnProperty"), null);
  assert.equal(eventOfIntent({ k: "cmd", c: { k: "tpl" } }), "order");
  assert.equal(eventOfIntent({ k: "cmd", c: { k: "tplClear" } }), "order");
  assert.equal(eventOfIntent({ k: "cmd", c: { k: "own" } }), null);
  assert.equal(eventOfIntent({ k: "turn" }), null);
  assert.equal(eventOfIntent(null), null);
});
test("tapLog passes every line on and names the events; tapPanel names an order the loop took", () => {
  const got = [], seen = [];
  const log = tapLog({ say: (k) => seen.push(k), view: 1 }, (e) => got.push(e));
  log.say("log.mazeLost"); log.say("log.dots");
  assert.deepEqual(seen, ["log.mazeLost", "log.dots"]);
  assert.deepEqual(got, ["lost"]);
  assert.equal(log.view, 1);

  let cb = null, answer = true;
  const panel = tapPanel({ onIntent(f){ cb = f; }, other: 5 }, (e) => got.push(e));
  panel.onIntent(() => answer);
  assert.equal(panel.other, 5);
  got.length = 0;
  assert.equal(cb({ k: "cmd", c: { k: "tpl" } }), true);
  answer = false;
  assert.equal(cb({ k: "cmd", c: { k: "tpl" } }), false);      // not sent yet: no sound
  answer = undefined;
  cb({ k: "cmd", c: { k: "own" } });
  assert.deepEqual(got, ["order"]);
});

function fakeButton(){
  const attrs = {}, on = {};
  return { attrs, title: "", setAttribute(k, v){ attrs[k] = v; }, addEventListener(t, f){ on[t] = f; }, click(){ on.click(); } };
}
const fakeSettings = (muted = false) => {
  let vols = { master: { pct: 100, muted }, music: { pct: 100, muted: false } };
  const subs = new Set();
  return { volumes: () => vols, subscribe(f){ subs.add(f); return () => subs.delete(f); },
           setMuted(g, on){ vols = { ...vols, [g]: { ...vols[g], muted: on } }; for (const f of subs) f(); } };
};
const memStore = (o = {}) => ({ getItem: (k) => (k in o ? o[k] : null), setItem: (k, v) => { o[k] = v; },
                                removeItem: (k) => { delete o[k]; }, o });

test("the sound button and the Settings' Master mute are one switch, both ways", () => {
  const b = fakeButton(), st = fakeSettings(), calls = [];
  const tg = createSoundToggle(b, masterMute(st), { onChange: (v) => calls.push(v), label: (on) => (on ? "on" : "off") });
  assert.equal(tg.on(), true);
  assert.equal(b.attrs["aria-pressed"], "true");
  assert.equal(b.title, "on");
  b.click();                                             // the button mutes the Master
  assert.equal(st.volumes().master.muted, true);
  assert.equal(b.attrs["aria-pressed"], "false");
  st.setMuted("master", false);                          // the panel's Mute brings the button back
  assert.equal(tg.on(), true);
  assert.equal(b.attrs["aria-pressed"], "true");
  st.setMuted("music", true);                            // another group: the button does not move
  assert.equal(b.attrs["aria-pressed"], "true");
  assert.deepEqual(calls, [true, false, true]);
});
test("the old sound-off choice (pac.sound = 0) moves to the Master mute once", () => {
  const st = fakeSettings(), old = memStore({ "pac.sound": "0" });
  assert.equal(masterMute(st, old).on(), false);
  assert.equal("pac.sound" in old.o, false);
  const st2 = fakeSettings(), old2 = memStore({ "pac.sound": "1" });
  assert.equal(masterMute(st2, old2).on(), true);
  assert.equal("pac.sound" in old2.o, false);
  const bad = { getItem(){ throw new Error("x"); } };
  assert.equal(masterMute(fakeSettings(), bad).on(), true);   // a broken storage: no throw
});

test("the wiring: unlock on the first gesture only, events reach the audio, toggle mutes", () => {
  const log = [], listeners = {};
  const win = { addEventListener: (t, f) => { (listeners[t] ||= []).push(f); }, removeEventListener: (t, f) => {
    listeners[t] = (listeners[t] || []).filter((x) => x !== f); } };
  const audio = { unlock: () => log.push("unlock"), cue: (n) => log.push("cue:" + n), setEnabled: (v) => log.push("en:" + v) };
  const b = fakeButton();
  const w = createAudioWiring({ button: b, win, doc: {}, numbers: {}, text: (k) => k, createAudio: () => audio });
  assert.deepEqual(log, ["en:true"]);
  listeners.pointerdown[0]();
  assert.deepEqual(log.slice(1), ["unlock"]);
  assert.equal((listeners.keydown || []).length, 0);       // all listeners went with the first
  w.event("order");
  b.click();
  w.tapLog({ say(){} }).say("log.mazeTaken");
  assert.deepEqual(log.slice(2), ["cue:order", "en:false", "cue:conquered"]);
});
