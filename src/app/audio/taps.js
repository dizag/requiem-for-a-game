// src/app/audio/taps.js — the places the sound listens without changing
// what they do: the event log's lines (a maze taken or lost, a delivery) and
// the command panel's orders. Each tap wraps an object and passes every call
// through as before; only then does it name the event.

// an event-log line key -> the sound's event name
export const LOG_EVENT = Object.freeze({
  "log.mazeTaken": "conquered",
  "log.mazeLost": "lost",
  "log.delivered": "delivered",
});

// a command intent (k "cmd") by its command's kind -> the event name:
// an order to a ghost (a template set or cleared), not the panel's "own"
export const ORDER_EVENT = Object.freeze({ tpl: "order", tplClear: "order" });

export const eventOfLog = (key) => (Object.hasOwn(LOG_EVENT, key) ? LOG_EVENT[key] : null);
export const eventOfIntent = (it) =>
  it && it.k === "cmd" && it.c && Object.hasOwn(ORDER_EVENT, it.c.k) ? ORDER_EVENT[it.c.k] : null;

/** log {say(key, args), ...}: the same log, which also names the events of its lines */
export function tapLog(log, emit){
  return { ...log, say(key, args){
    log.say(key, args);
    const e = eventOfLog(key);
    if (e) emit(e);
  } };
}

/** panel {onIntent(f), ...}: the same panel; an order the loop took (its
 *  answer is not false: false = not sent yet, the panel tries again) is named */
export function tapPanel(panel, emit){
  return { ...panel, onIntent(f){
    panel.onIntent((it) => {
      const r = f(it);
      const e = eventOfIntent(it);
      if (e && r !== false) emit(e);
      return r;
    });
  } };
}
