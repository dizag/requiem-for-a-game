// telemetry-port.cjs — the TelemetrySink port: emit(kind, fields) writes one
// diagnostic line, close() ends the sink. NO_TELEMETRY is the off sink (the
// null object, as NO_EVENTS is for the bus): a part built without telemetry
// emits into nothing. A line is {ts, mono, kind, ...fields}; the fields name
// the room, the seat and the tick where they apply, never a socket.
"use strict";

const NO_TELEMETRY = Object.freeze({ on: false, emit() {}, close() { return Promise.resolve(); } });

// quiet(fn): fn, but a throw inside it is swallowed (counted on quiet.errors
// and told once on the console) — the log never breaks play. Every way the
// relay calls into the log (bus listeners, timers, the lag watcher, the
// pages' messages) goes through it.
function quiet(fn) {
  return function quietly(...a) {
    try { return fn.apply(this, a); } catch (e) {
      if (quiet.errors++ === 0) console.error("[netlog] " + (e && e.stack || e));
      return undefined;
    }
  };
}
quiet.errors = 0;

module.exports = { NO_TELEMETRY, quiet };
