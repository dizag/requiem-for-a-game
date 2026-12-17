// tap-frames.cjs — tapFrames: a decorator on the router's handler table.
// Each input frame type (I, N, F, H, p) runs its own handler first, with the
// same arguments, then the probe is told (onFrame). The handlers never know.
"use strict";

const FRAME_TYPES = ["I", "N", "F", "H", "p"];

function tapFrames(table, probe) {
  const out = { ...table };
  for (const t of FRAME_TYPES) {
    const h = table[t];
    if (typeof h !== "function") continue;
    out[t] = (ws, m, buf) => {
      const ret = h(ws, m, buf);
      try { probe.onFrame(ws, m); } catch (e) { /* the log never breaks play */ }
      return ret;
    };
  }
  return out;
}

module.exports = { tapFrames, FRAME_TYPES };
