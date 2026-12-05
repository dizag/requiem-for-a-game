// mission-app.test.mjs — economy Task 15: the page side of a mission. The
// delivery window (MissionModel: the relay's {t:"mission"} messages to the
// taker, a local countdown from `left`; MissionWiring: paid / gone show
// their text, then close after the notice time), the mission plugin's
// viewData (the packages on the floor, a carried mark on its hero) and the
// package's "Pixel night" sprite (mission/view.js draw2d).
import { test } from "node:test";
import assert from "node:assert/strict";
import { MissionModel } from "../src/app/mission/model.js";
import { MissionWiring } from "../src/app/mission/wiring.js";
import { setLang, t } from "../src/lang/index.js";
import { PageState } from "../src/app/session/page-state.js";
import { SignalRouter } from "../src/app/signals.js";
import { ECON_T } from "../src/adapters/net-relay/relay-net.js";

const Core = await import("./fixtures/core.mjs");
const mission = (await import("../src/plugins/mission/index.js")).default;
const { setCarry } = await import("../src/plugins/mission/index.js");
const view = await import("../src/plugins/mission/view.js");
const { buildView } = await import("../src/core/view.js");
const { keyOf } = await import("../src/core/machine/util.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const { themeOf, pluginTheme, CELL } = await import("../src/adapters/render-canvas2d/draw.js");

const TAKEN = { t: "mission", id: "m1", dest: { x: 2, y: -1, label: "B3" }, reward: 150, left: 125000 };

const say = (p) => (p ? t(p.key, p.args) : "");

test("apply taken msg shows dest, reward, time", () => {
  setLang("en");
  const m = new MissionModel({ now: () => 1000 });
  assert.deepEqual(m.apply(TAKEN), { id: "m1", label: "B3", dest: { x: 2, y: -1 }, reward: 150, endsAt: 126000 });
  assert.deepEqual(m.leftAt(1000), { min: 2, sec: 5 });
  const p = m.panel(1000);
  assert.equal(p.open, true);
  assert.equal(say(p.to), "Take it to B3");
  assert.equal(say(p.way), "Where: square 2, -1", "no square of mine known: the square itself");
  assert.equal(say(p.reward), "Reward: 150 points");
  assert.equal(say(p.left), "Time left: 2:05");
  assert.equal(p.note, null);
  // another message type changes nothing; nothing before a taken shows nothing
  m.apply({ t: "shop", points: 1 });
  assert.equal(m.state.id, "m1");
  assert.equal(new MissionModel({ now: () => 0 }).panel(0).open, false);
});

// owner 2026-12-05: the way is said from my square; an unnamed square has no "to" line
const sayWay = (p) => t(p.way.key, Object.fromEntries(Object.entries(p.way.args || {})
  .map(([k, v]) => [k, v && v.key ? t(v.key, v.args) : v])));
test("way line says the way from my square", () => {
  setLang("en");
  const m = new MissionModel({ now: () => 0 });
  m.apply({ ...TAKEN, dest: { x: 2, y: -1, label: "" } });
  assert.equal(m.panel(0, { x: 0, y: 0 }).to, null, "no label: no to line");
  assert.equal(sayWay(m.panel(0, { x: 0, y: 0 })), "Where: 1 maze north, 2 mazes east");
  assert.equal(sayWay(m.panel(0, { x: 2, y: 3 })), "Where: 4 mazes north");
  assert.equal(sayWay(m.panel(0, { x: 5, y: -1 })), "Where: 3 mazes west");
  assert.equal(sayWay(m.panel(0, { x: 2, y: -2 })), "Where: 1 maze south");
  assert.equal(sayWay(m.panel(0, { x: 2, y: -1 })), "Where: this maze");
  setLang("bg");
  assert.equal(sayWay(m.panel(0, { x: 0, y: 0 })), "Къде: 1 лабиринт на север, 2 лабиринта на изток");
  setLang("en");
});

test("countdown never below 0:00", () => {
  setLang("en");
  const m = new MissionModel({ now: () => 0 });
  m.apply({ ...TAKEN, left: 1500 });
  assert.deepEqual(m.leftAt(0), { min: 0, sec: 2 }, "a part second counts as a second");
  assert.deepEqual(m.leftAt(1500), { min: 0, sec: 0 });
  assert.deepEqual(m.leftAt(999999), { min: 0, sec: 0 });
  assert.equal(say(m.panel(999999).left), "Time left: 0:00");
  m.apply({ ...TAKEN, left: -5 });
  assert.deepEqual(m.leftAt(0), { min: 0, sec: 0 }, "a bad left is no time");
});

// fake timers: after(ms, fn) -> cancel, every(ms, fn) -> stop; run(ms) moves time on
function fakeClock(){
  let now = 0, seq = 0;
  const jobs = new Map();
  const add = (ms, fn, again) => { const id = ++seq; jobs.set(id, { at: now + ms, ms, fn, again }); return () => jobs.delete(id); };
  return {
    now: () => now,
    after: (ms, fn) => add(ms, fn, false),
    every: (ms, fn) => add(ms, fn, true),
    run(ms){
      const end = now + ms;
      for (;;){
        const due = [...jobs.entries()].filter(([, j]) => j.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        const [id, j] = due;
        now = j.at;
        if (j.again) j.at += j.ms; else jobs.delete(id);
        j.fn();
      }
      now = end;
    },
    get jobs(){ return jobs.size; },
  };
}
function wired(noticeMs = 3000){
  const clock = fakeClock(), shown = [];
  const w = new MissionWiring({ doc: null, host: null, now: clock.now, timers: clock, noticeMs,
    createView: () => ({ render: (p) => shown.push(p) }) });
  return { w, clock, shown, last: () => shown[shown.length - 1] };
}

test("paid msg shows paid text then closes", () => {
  setLang("en");
  const { w, clock, last } = wired(3000);
  w.onMsg(TAKEN);
  assert.equal(last().open, true);
  clock.run(1000);
  assert.equal(say(last().left), "Time left: 2:04", "the window counts down each second");
  w.onMsg({ t: "mission", id: "m1", paid: 150 });
  assert.equal(last().open, true);
  assert.equal(say(last().note), "Delivered! +150 points");
  assert.equal(last().to, null, "the paid text alone");
  clock.run(2999);
  assert.equal(last().open, true, "still shown before the notice time");
  clock.run(1);
  assert.equal(last().open, false, "closed after the notice time");
  assert.equal(clock.jobs, 0, "no timer left running");
  // the notice time is a config number of the look (assets-pixelnight)
  assert.ok(Number.isInteger(loadAssets().get("notice").missionMs) && PIXEL_NIGHT.notice.missionMs > 0);
});

test("gone closes", () => {
  setLang("en");
  const { w, clock, last } = wired(2000);
  w.onMsg(TAKEN);
  w.onMsg({ t: "mission", id: "other", gone: true });
  assert.equal(last().note, null, "another mission's gone changes nothing");
  w.onMsg({ t: "mission", id: "m1", gone: true });
  assert.equal(say(last().note), "The package is gone.");
  clock.run(2000);
  assert.equal(last().open, false);
  // a new taken after the old one is gone shows the new one
  w.onMsg({ ...TAKEN, id: "m2", left: 60000 });
  assert.equal(last().open, true);
  assert.equal(say(last().left), "Time left: 1:00");
  assert.equal(clock.jobs, 1, "only the countdown runs");
});

test("mission msg reaches the window through the signal router (room net or lobby line)", () => {
  assert.ok(ECON_T.has("mission"), "relay-net passes {t:mission} on like the shop's answer");
  const got = [];
  const router = new SignalRouter({ state: new PageState(), alertBar: { code: () => "", show(){}, hide(){} },
    portal: { onTransit(){} }, lobby: null, openPresence: () => null,
    econ: { mission: (m) => got.push(m) } });
  router.onSignal(TAKEN);
  assert.deepEqual(got, [TAKEN]);
});

function world(){
  const w = Core.createWorld({ seed: 3, nHeroes: 2 });
  w.start(); w.stepTick();
  return w;
}

test("viewData lists parcels and a carried mark for the carrier hero", () => {
  const w = world();
  assert.equal(mission.viewData(w), null, "nothing to show: no entry");
  assert.equal(mission.viewData({ layerState: {} }), null, "no layer: no entry");
  w.parcels.add(keyOf(5, 1));
  w.parcels.add(keyOf(1, 5));
  setCarry(w, w.heroes[1], 1);
  const sum = JSON.stringify(w.layerSums());
  const d = mission.viewData(w);
  assert.equal(JSON.stringify(w.layerSums()), sum, "viewData does not touch the world");
  assert.deepEqual(d.parcels, [{ x: 1, y: 5 }, { x: 5, y: 1 }], "in key order");
  const h = w.heroes[1];
  assert.deepEqual(d.carried, [{ id: 1, x: h.x / w.SCALE, y: h.y / w.SCALE }]);
  assert.deepEqual(buildView(w, 0, {}).plugins.mission, d, "the View carries the entry");
  assert.ok(typeof mission.view === "string" && mission.view.endsWith("/mission/view.js"));
});

function recCtx(log){
  return new Proxy({}, {
    get: (_, k) => (...a) => { log.push([k, ...a]); },
    set: (_, k, v) => { log.push(["=" + String(k), v]); return true; },
  });
}

test("pixelnight draws package sprite on a parcels cell", () => {
  const theme = pluginTheme(themeOf(loadAssets()));
  assert.deepEqual(theme.parcel, PIXEL_NIGHT.parcel, "the plugin theme carries the package's look");
  const log = [];
  view.draw2d(recCtx(log), { parcels: [{ x: 4, y: 4 }], carried: [] }, theme);
  const body = log.findIndex((e) => e[0] === "=fillStyle" && e[1] === PIXEL_NIGHT.parcel.body);
  assert.ok(body >= 0, "the box in the package colour");
  const r = log.slice(body).find((e) => e[0] === "fillRect");
  assert.ok(r, "a box drawn");
  const [, x, y, wd, ht] = r;
  assert.ok(Math.abs(x + wd / 2 - 4 * CELL) < 1e-9 && Math.abs(y + ht / 2 - 4 * CELL) < 1e-9, "centred on the cell");
  assert.ok(log.some((e) => e[0] === "=fillStyle" && e[1] === PIXEL_NIGHT.parcel.tape), "the tape");
  // a carried mark is a smaller package above its hero
  const log2 = [];
  view.draw2d(recCtx(log2), { parcels: [], carried: [{ id: 0, x: 2, y: 3 }] }, theme);
  const r2 = log2.find((e) => e[0] === "fillRect");
  assert.ok(r2 && r2[3] < wd, "smaller than a floor package");
  assert.ok(r2[2] + r2[4] / 2 < 3 * CELL, "above the hero");
  assert.doesNotThrow(() => view.draw2d(recCtx([]), null, theme));
  assert.doesNotThrow(() => view.draw2d(recCtx([]), { parcels: [{ x: 1, y: 1 }] }, { cell: 20 }));
});

test("the mission keys exist in en and bg", async () => {
  const en = (await import("../src/lang/en.js")).default;
  const bg = (await import("../src/lang/bg.js")).default;
  const keys = ["mission.title", "mission.to", "mission.reward", "mission.left", "mission.paid",
                "mission.gone", "pickup.package"];
  assert.deepEqual(keys.map((k) => en[k]), ["Delivery", "Take it to {label}", "Reward: {reward} points",
    "Time left: {min}:{sec}", "Delivered! +{reward} points", "The package is gone.", "Package"]);
  for (const k of keys) assert.ok(bg[k], "bg " + k);
});
