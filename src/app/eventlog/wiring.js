// src/app/eventlog/wiring.js — the event log built for the page (owner
// 2026-12-08: a see-through console, bottom-left of the maze, "like
// Counter-Strike"): the log (event-log.js) on its view (view.js, in host)
// with the config numbers, and the maze watch (watch.js) that feeds it.
//   host: #eventLog; o.numbers: DEFAULTS (EVENT_LOG_SHOW_MS / _FADE_MS / _MAX);
//   o.now / o.timers: the clock and timers (the page's unless a test gives its own);
//   o.onLines(lines): optional, told the shown lines after each redraw (the sound listens).
// Answers {say(key, args), view(v, info), setOpen(on), cover()}: cover the share of the maze's
// box the shown lines take from its bottom (view.js); say for the signal
// router and the delivery window, view once per frame with my loop's View,
// setOpen from the log's icon (open: the lines stay; closed: they fade).
import { EventLog } from "./event-log.js";
import { createEventLogView } from "./view.js";
import { createEventWatch } from "./watch.js";

const PAGE_TIMERS = { after: (ms, f) => { const h = setTimeout(f, ms); return () => clearTimeout(h); } };

const tapped = (view, onLines) => (onLines ? { render(lines){ view.render(lines); onLines(lines); } } : view);

export function createEventLogWiring(host, { numbers, now = () => Date.now(), timers = PAGE_TIMERS, onLines = null }){
  const shown = createEventLogView(host, { fadeMs: numbers.EVENT_LOG_FADE_MS });
  const view = tapped(shown, onLines);
  const log = new EventLog({ view, now, timers,
    showMs: numbers.EVENT_LOG_SHOW_MS, fadeMs: numbers.EVENT_LOG_FADE_MS, max: numbers.EVENT_LOG_MAX });
  const watch = createEventWatch((k, a) => log.say(k, a), { dotsStep: numbers.EVENT_LOG_DOTS_STEP });
  return { say: (k, a) => log.say(k, a), view: (v, info) => watch.view(v, info), setOpen: (on) => log.setOpen(on),
           cover: () => shown.cover() };
}
