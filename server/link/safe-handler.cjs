// safe-handler.cjs — guardHandler(fn, log): fn wrapped so a throw is caught
// and logged by the error's name only (never the frame, never the message
// text, which may carry an id or an address). One bad frame never takes the
// relay down (final fix wave C1).
"use strict";

const nameOf = (e) => (e && typeof e.name === "string" && e.name) || "error";

const guardHandler = (fn, log) => (...args) => {
  try { return fn(...args); }
  catch (e) { log("socket message handler failed: " + nameOf(e)); return undefined; }
};

module.exports = { guardHandler };
