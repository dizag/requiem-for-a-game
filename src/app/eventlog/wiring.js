// src/app/eventlog/wiring.js — the event log built for the page (owner
// 2026-12-08: a see-through console, bottom-left of the maze, "like
// Counter-Strike"): the log (event-log.js) on its view (view.js, in host)
// with the config numbers, and the maze watch (watch.js) that feeds it.
//   host: #eventLog; o.numbers: DEFAULTS (EVENT_LOG_SHOW_MS / _FADE_MS / _MAX);
//   o.now / o.timers: the clock and timers (the page's unless a test gives its own).
// Answers {say(key, args), view(v, info)}: say for the signal router and the
// delivery window, view once per frame with my loop's View.
import { EventLog } from "./event-log.js";
import { createEventLogView } from "./view.js";
import { createEventWatch } from "./watch.js";

const PAGE_TIMERS = { after: (ms, f) => { const h = setTimeout(f, ms); return () => clearTimeout(h); } };

export function createEventLogWiring(host, { numbers, now = () => Date.now(), timers = PAGE_TIMERS }){
  const log = new EventLog({ view: createEventLogView(host, { fadeMs: numbers.EVENT_LOG_FADE_MS }), now, timers,
    showMs: numbers.EVENT_LOG_SHOW_MS, fadeMs: numbers.EVENT_LOG_FADE_MS, max: numbers.EVENT_LOG_MAX });
  const watch = createEventWatch((k, a) => log.say(k, a), { dotsStep: numbers.EVENT_LOG_DOTS_STEP });
  return { say: (k, a) => log.say(k, a), view: (v, info) => watch.view(v, info) };
}
