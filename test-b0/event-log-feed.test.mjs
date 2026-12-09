// event-log-feed.test.mjs — what feeds the event log (owner 2026-12-08):
// the maze watch (my death, flags), the log's timer, and the signal router's
// lines (maze taken / lost, under attack / attack over). Fakes only, no DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEventWatch } from "../src/app/eventlog/watch.js";
import { EventLog } from "../src/app/eventlog/event-log.js";
import { PageState } from "../src/app/session/page-state.js";
import { SignalRouter } from "../src/app/signals.js";
import { AttackBook } from "../src/app/command/attack-book.js";

const view = (o = {}) => ({ cols: 10, rows: 8, me: 0, mode: "c", tick: 1, state: "play",
  heroes: [{ alive: true }], ...o });
const tower = (holder) => ({ holder });

function watched(){
  const said = [];
  return { said, w: createEventWatch((k, a) => said.push([k, a])) };
}

test("watch: my hero falling says 'you died' once", () => {
  const { said, w } = watched();
  w.view(view());
  w.view(view({ tick: 2, heroes: [{ alive: false }] }));
  w.view(view({ tick: 3, heroes: [{ alive: false }] }));
  assert.deepEqual(said, [["log.died", null]]);
});

test("watch: a conquest death (the maze goes to 'cool' on that tick) says 'you died'", () => {
  const { said, w } = watched();
  w.view(view());
  w.view(view({ tick: 2, state: "cool", heroes: [{ alive: false }] }));
  assert.deepEqual(said, [["log.died", null]]);
});

test("watch: no death line when parked at a portal, watching, or not in play", () => {
  const { said, w } = watched();
  w.view(view());
  w.view(view({ tick: 2, heroes: [{ alive: false }] }), { away: true });
  w.view(view({ tick: 3 }));
  w.view(view({ tick: 4, heroes: [{ alive: false }], watching: 1 }));
  w.view(view({ tick: 5 }));
  w.view(view({ tick: 6, state: "ready" }));
  w.view(view({ tick: 7, heroes: [{ alive: false }], state: "ready" }));
  assert.deepEqual(said, []);
});

test("watch: flags taken and lost with my count", () => {
  const { said, w } = watched();
  w.view(view({ plugins: { towers: { towers: [tower(1), tower(1), tower(null)] } } }));
  w.view(view({ tick: 2, plugins: { towers: { towers: [tower(0), tower(1), tower(null)] } } }));
  w.view(view({ tick: 3, siege: { towers: [tower(1), tower(1), tower(null)] } }));
  assert.deepEqual(said, [["log.flagTaken", { k: 1, n: 3 }], ["log.flagLost", { k: 0, n: 3 }]]);
});

test("watch: another maze starts anew (no line from the switch)", () => {
  const { said, w } = watched();
  w.view(view({ heroes: [{ alive: true }] }));
  w.view(view({ cols: 20, heroes: [{ alive: false }] }));
  w.view(view({ cols: 20, tick: 0, heroes: [{ alive: false }] }));
  assert.deepEqual(said, []);
});

test("log: redraws when a line fades and when it goes, then stops", () => {
  let t = 0; const draws = []; let pending = null;
  const timers = { after(ms, f){ pending = { at: t + ms, f }; return () => { pending = null; }; } };
  const log = new EventLog({ view: { render: (l) => draws.push(l.map((x) => x.fading)) },
    now: () => t, timers, showMs: 4500, fadeMs: 600, max: 5 });
  log.say("log.died");
  assert.deepEqual(draws, [[false]]);
  assert.equal(pending.at, 3900);
  t = pending.at; { const f = pending.f; pending = null; f(); }
  assert.deepEqual(draws.at(-1), [true]);
  assert.equal(pending.at, 4500);
  t = pending.at; { const f = pending.f; pending = null; f(); }
  assert.deepEqual(draws.at(-1), []);
  assert.equal(pending, null);
});

test("log open: the last lines stay, no timer; closed again: the screen empties, new lines fade", () => {
  let t = 0; const draws = []; let pending = null;
  const timers = { after(ms, f){ pending = { at: t + ms, f }; return () => { pending = null; }; } };
  const log = new EventLog({ view: { render: (l) => draws.push(l.map((x) => x.key)) },
    now: () => t, timers, showMs: 4500, fadeMs: 600, max: 5 });
  log.say("log.a");
  t = 10000;
  log.setOpen(true);
  assert.deepEqual(draws.at(-1), ["log.a"], "the faded line is back");
  assert.equal(pending, null, "no timer while open");
  log.say("log.b");
  assert.deepEqual(draws.at(-1), ["log.a", "log.b"]);
  assert.equal(pending, null);
  log.setOpen(false);
  assert.deepEqual(draws.at(-1), []);
  log.say("log.c");
  assert.deepEqual(draws.at(-1), ["log.c"]);
  assert.equal(pending.at, 10000 + 3900);
});

function router(){
  const said = [];
  const state = new PageState();
  state.lobby = { setOwned(){} };
  const alertBar = { code: () => "", show(){}, hide(){} };
  const r = new SignalRouter({ state, alertBar, portal: { onTransit(){} }, lobby: state.lobby,
    openPresence: () => ({ home(){} }), book: new AttackBook(), log: { say: (k, a) => said.push([k, a]) } });
  return { said, r };
}

test("signals: maze taken / lost reach the log", () => {
  const { said, r } = router();
  r.onSignal({ t: "owned", code: "M1" });
  r.onSignal({ t: "lost", code: "M1" });
  assert.deepEqual(said, [["log.mazeTaken", { code: "M1" }], ["log.mazeLost", { code: "M1" }]]);
});

test("signals: under attack once, attack over once", () => {
  const { said, r } = router();
  r.onSignal({ t: "alert", code: "M2", n: 1 });
  r.onSignal({ t: "alert", code: "M2", n: 3 });
  r.onSignal({ t: "alert", code: "M2", n: 0 });
  r.onSignal({ t: "alert", code: "M2", n: 0 });
  assert.deepEqual(said, [["log.underAttack", { code: "M2" }], ["log.attackOver", { code: "M2" }]]);
});
