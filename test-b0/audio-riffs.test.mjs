import { test } from "node:test";
import assert from "node:assert/strict";
import { createRiffSeq } from "../src/adapters/audio-webaudio/riff-seq.js";
import { RIFFS, SHAPES } from "../src/adapters/audio-webaudio/riff-table.js";
import { driveCurve } from "../src/adapters/audio-webaudio/guitar.js";
import { createAudio } from "../src/adapters/audio-webaudio/audio.js";
import { createRiffGate } from "../src/app/audio/riff-gate.js";
import { createDanger, threatDistance } from "../src/app/audio/danger.js";
import { createLogLines } from "../src/app/audio/log-lines.js";
import { createAudioWiring } from "../src/app/audio/wiring.js";
import { AUDIO, checkAudio } from "../src/config/audio.js";

const BPM = { danger: AUDIO.riffDangerBpm, log: AUDIO.riffLogBpm };

test("the riff table: every step names a shape and fits its part", () => {
  for (const [kind, r] of Object.entries(RIFFS)){
    assert.ok(r.bodies.length >= 3 && r.endings.length >= 2, kind);
    for (const body of r.bodies) for (const [at, len, shape] of body){
      assert.ok(Object.hasOwn(SHAPES, shape), shape);
      assert.ok(at >= 0 && len > 0 && at + len <= r.bodyLen, kind + " body step " + at);
    }
    for (const end of r.endings) for (const [, len, shape] of end) assert.ok(Object.hasOwn(SHAPES, shape) && len > 0);
  }
});

test("riff-seq: the same seed plays the same riffs, another seed others", () => {
  const take = (seed) => { const s = createRiffSeq({ seed, root: 46 });
    return Array.from({ length: 8 }, (_, i) => s.next(i % 2 ? "log" : "danger", 120)); };
  assert.deepEqual(take(7), take(7));
  assert.notDeepEqual(take(7), take(8));
});

test("riff-seq: never the same body twice in a row; every body and ending comes up", () => {
  for (const kind of Object.keys(RIFFS)){
    const s = createRiffSeq({ seed: 3, root: 46 });
    const bodies = new Set(), endings = new Set();
    let last = -1;
    for (let i = 0; i < 60; i++){
      const r = s.next(kind, BPM[kind]);
      assert.notEqual(r.body, last, kind + " repeated a body");
      last = r.body; bodies.add(r.body); endings.add(r.ending);
    }
    assert.equal(bodies.size, RIFFS[kind].bodies.length, kind);
    assert.equal(endings.size, RIFFS[kind].endings.length, kind);
  }
});

test("riff-seq: a riff is short (1-3 s at the config tempo), in time and in the music's key", () => {
  const s = createRiffSeq({ seed: 11, root: AUDIO.root });
  for (let i = 0; i < 20; i++) for (const kind of Object.keys(RIFFS)){
    const r = s.next(kind, BPM[kind]);
    assert.ok(r.dur >= 1 && r.dur <= 3, kind + " lasts " + r.dur);
    for (const e of r.events){
      assert.ok(e.t >= 0 && e.t + e.dur <= r.dur + 1e-9);
      assert.ok(e.vel > 0 && e.vel <= 1);
      for (const m of e.midi) assert.ok(m >= AUDIO.root && m <= AUDIO.root + 24, "midi " + m);
    }
    const lastEv = r.events[r.events.length - 1];
    assert.equal(lastEv.mute, false, "a riff ends on an open note (the amp closes on it)");
    assert.ok(Math.abs(lastEv.t + lastEv.dur - r.dur) < 1e-9);
  }
  assert.equal(s.next("nope", 100), null);
  assert.equal(s.next("toString", 100), null);
});

test("the log riff is faster than the danger riff and gallops on muted chugs", () => {
  assert.ok(AUDIO.riffLogBpm > AUDIO.riffDangerBpm);
  const s = createRiffSeq({ seed: 5, root: 46 });
  const r = s.next("log", AUDIO.riffLogBpm);
  assert.ok(r.events.filter((e) => e.mute).length >= r.events.length / 2);
});

test("the overdrive curve: odd, rising, bounded by 1", () => {
  const c = driveCurve(20, 101);
  assert.ok(Math.abs(c[0] + 1) < 1e-6 && Math.abs(c[100] - 1) < 1e-6 && Math.abs(c[50]) < 1e-6);
  for (let i = 1; i < c.length; i++) assert.ok(c[i] >= c[i - 1]);
});

test("riff-gate: a kind waits its gap, the other kind does not", () => {
  const g = createRiffGate({ danger: 1000, log: 500 });
  assert.equal(g.ready("danger", 0), true);
  g.played("danger", 0);
  assert.equal(g.ready("danger", 999), false);
  assert.equal(g.ready("log", 10), true);
  assert.equal(g.ready("danger", 1000), true);
  assert.equal(g.ready("other", 0), true);
});

// a View with my hero at (5,5) and ghosts where asked
const V = (ghosts, o = {}) => ({ state: "play", mode: "conquest", me: 0, watching: null, net: null,
  heroes: [{ x: 5, y: 5, alive: true, pow: 0, shield: false }], ghosts, ...o });
const G = (x, y, o = {}) => ({ x, y, eaten: false, see: { maze: true, minimap: true }, ...o });

test("danger: a hunting ghost near; not when it is eaten, hidden, frightened, or I cannot be caught", () => {
  assert.equal(threatDistance(V([G(8, 5), G(5, 7)])), 2);
  assert.equal(threatDistance(V([G(5, 6, { eaten: true })])), Infinity);
  assert.equal(threatDistance(V([G(5, 6, { see: { maze: false } })])), Infinity);
  assert.equal(threatDistance(V([G(5, 6)], { heroes: [{ x: 5, y: 5, alive: true, pow: 900 }] })), Infinity);
  assert.equal(threatDistance(V([G(5, 6)], { heroes: [{ x: 5, y: 5, alive: true, pow: 0, shield: true }] })), Infinity);
  assert.equal(threatDistance(V([G(5, 6)], { heroes: [{ x: 5, y: 5, alive: false, pow: 0 }] })), Infinity);
  assert.equal(threatDistance(V([G(5, 6)], { state: "cool" })), Infinity);
  assert.equal(threatDistance(V([G(5, 6)], { watching: 0 })), Infinity);
  assert.equal(threatDistance(V([G(5, 6)]), { away: true }), Infinity);
  // owned: the owner's own ghosts; an attacker is hunted unless it is powered
  const owned = { mode: "owned", conquest: { ownerSeat: 0 } };
  assert.equal(threatDistance(V([G(5, 6)], owned)), Infinity);
  assert.equal(threatDistance(V([G(5, 6)], { ...owned, conquest: { ownerSeat: 1 } })), 1);
  assert.equal(threatDistance(null), Infinity);
  assert.equal(threatDistance({}), Infinity);
});

test("danger: the riff fires on entering only, and again only after the danger cleared", () => {
  let n = 0;
  const d = createDanger({ near: 3, clear: 5 }, () => n++);
  const at = (dist) => d.view(V([G(5 + dist, 5)]));
  at(8); assert.equal(n, 0);
  at(3); assert.equal(n, 1); assert.equal(d.on(), true);
  at(1); at(2.5); at(4); at(3); at(5);       // inside the clear ring: still the same danger
  assert.equal(n, 1);
  at(6); assert.equal(d.on(), false);
  at(2); assert.equal(n, 2);
  d.view(V([G(5, 6)], { state: "over" }));    // the game ended: calm
  assert.equal(d.on(), false);
});

test("log-lines: a line with a new id is new; a repeat (same id) or an older one is not; one call per redraw", () => {
  const got = [];
  const ll = createLogLines((fresh) => got.push(fresh.map((l) => l.id)));
  ll.lines([]);
  ll.lines([{ id: 1 }]);
  ll.lines([{ id: 1 }]);                       // a redraw (fade) of the same line
  ll.lines([{ id: 1 }, { id: 2 }, { id: 3 }]); // two at once
  ll.lines([{ id: 3 }]);
  ll.lines(null);
  assert.deepEqual(got, [[1], [2, 3]]);
});

test("the wiring: danger entry and a new log line ask for their riffs, each kind held by its cooldown", () => {
  const asked = [];
  let t = 0, busy = false;
  const audio = { unlock(){}, cue(){}, setEnabled(){}, riff: (k) => { asked.push(k); return !busy; } };
  const win = { addEventListener(){}, removeEventListener(){} };
  const btn = { setAttribute(){}, addEventListener(){} };
  const w = createAudioWiring({ button: btn, win, doc: {}, store: null, text: String, createAudio: () => audio,
    numbers: { ...AUDIO, riffDangerGapMs: 1000, riffLogGapMs: 500, dangerCells: 3, dangerClearCells: 5 }, now: () => t });
  w.view(V([G(6, 5)]), {});
  w.view(V([G(9, 5)]), {}); w.view(V([G(5, 6)]), {});   // stayed in danger: once
  assert.deepEqual(asked, ["danger"]);
  w.logLines([{ id: 1 }]);
  t = 100; w.logLines([{ id: 2 }]);                     // within the log cooldown
  assert.deepEqual(asked, ["danger", "log"]);
  t = 700; busy = true; w.logLines([{ id: 3 }]);        // the adapter was busy: the cooldown is not spent
  t = 800; busy = false; w.logLines([{ id: 4 }]);
  assert.deepEqual(asked, ["danger", "log", "log", "log"]);
  w.view(V([G(15, 5)]), {}); w.view(V([G(6, 5)]), {});  // a new danger inside its cooldown: held
  assert.equal(asked.filter((k) => k === "danger").length, 1);
  t = 2000; w.view(V([G(15, 5)]), {}); w.view(V([G(6, 5)]), {});
  assert.equal(asked.filter((k) => k === "danger").length, 2);
});

test("the wiring with an audio without riffs (an old fake) does not throw", () => {
  const audio = { unlock(){}, cue(){}, setEnabled(){} };
  const w = createAudioWiring({ button: { setAttribute(){}, addEventListener(){} }, win: { addEventListener(){} },
    doc: {}, store: null, numbers: {}, text: String, createAudio: () => audio });
  w.view(V([G(5, 6)]), {}); w.logLines([{ id: 1 }]);
});

// a recording stand-in for an AudioContext (as audio-music.test.mjs), with a WaveShaper
function fakeCtx(){
  const log = [];
  const param = (name) => new Proxy({ value: 0 }, { get: (o, k) => (k in o ? o[k] : (...a) => { log.push(["param", name, k, ...a]); }) });
  const node = (type) => new Proxy({ type, gain: param(type + ".gain"), frequency: param("freq"), detune: param("detune"),
    Q: param("q"), buffer: null },
    { get: (o, k) => (k in o ? o[k] : (...a) => { log.push([type, k, ...a]); }), set: (o, k, v) => { o[k] = v; return true; } });
  const ctx = { currentTime: 0, sampleRate: 100, state: "running", log, gains: [],
    destination: node("dest"), suspend(){}, resume(){}, close(){},
    createGain: () => { const g = node("gain"); ctx.gains.push(g); return g; },
    createOscillator: () => node("osc"), createBiquadFilter: () => node("filter"),
    createBufferSource: () => node("src"), createDynamicsCompressor: () => node("comp"),
    createWaveShaper: () => node("shaper"),
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }) };
  return ctx;
}

test("the audio port's riff: silent before unlock and while off, one at a time, distorted, the music ducked", () => {
  const ctx = fakeCtx();
  const win = { AudioContext: function(){ return ctx; } };
  const doc = { hidden: false, addEventListener(){}, removeEventListener(){} };
  const a = createAudio({ numbers: AUDIO, win, doc, seed: 5 });
  assert.equal(a.riff("danger"), false, "no sound before the first gesture");
  a.unlock();
  const shapers = () => ctx.log.filter((l) => l[0] === "shaper" && l[1] === "connect").length;
  const oscs = () => ctx.log.filter((l) => l[0] === "osc" && l[1] === "start").length;
  const ducks = () => ctx.log.filter((l) => l[0] === "param" && l[1] === "gain.gain" && l[2] === "setTargetAtTime").length;
  const o0 = oscs(), d0 = ducks();
  assert.equal(a.riff("log"), true);
  assert.equal(shapers(), 1, "the riff goes through an overdrive");
  assert.ok(oscs() - o0 > 20);
  assert.ok(ducks() - d0 >= 2, "the music dips and comes back");
  assert.equal(a.riff("danger"), false, "another riff while one plays is dropped");
  ctx.currentTime += 5;
  assert.equal(a.riff("danger"), true);
  assert.equal(a.riff("nope"), false);
  ctx.currentTime += 5;
  a.setEnabled(false);
  assert.equal(a.riff("danger"), false, "off: silent");
  a.setEnabled(true);
  assert.equal(a.riff("danger"), true);
  a.dispose();
});

test("the config: the riff numbers are checked", () => {
  assert.equal(checkAudio(AUDIO), null);
  assert.match(checkAudio({ ...AUDIO, dangerClearCells: 1, dangerCells: 3 }), /dangerClearCells/);
  assert.match(checkAudio({ ...AUDIO, riffDrive: 0 }), /riffDrive/);
});
