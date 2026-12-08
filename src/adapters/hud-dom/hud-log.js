// src/adapters/hud-dom/hud-log.js — owner 2026-12-08: "on top of the maze
// only my points; every other line goes into the log (bottom-left)". The
// HUD's other lines (attempt, siege, net status, whom I watch, tempo) hand
// their text here instead of showing it; a line that changed becomes one
// line of the event log.
// A line is told by its channel. A ticking number (a countdown, a tick) is
// not a change: the text is compared with its numbers blanked, unless the
// channel asks for the exact text. An empty text logs nothing but is
// remembered, so the same text coming back is logged again.
//   say(key, args): the event log's line (EventLog.say); the key is always
//   "log.text" with {s: text} (the text is already in the chosen language).
const shape = (s) => s.replace(/\d+/g, "#");
const COMPARE = { true: (s) => s, false: shape };

export const HUD_LOG_KEY = "log.text";

export function createHudLog(say){
  const last = new Map();
  return {
    /** channel: a name; text: the line now ("" = none); exact: compare whole */
    put(channel, text, exact = false){
      const s = text || "";
      const k = COMPARE[!!exact](s);
      if (last.get(channel) === k) return;
      last.set(channel, k);
      if (s && say) say(HUD_LOG_KEY, { s });
    },
  };
}
