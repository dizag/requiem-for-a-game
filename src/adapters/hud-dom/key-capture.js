// src/adapters/hud-dom/key-capture.js — a keydown in the Settings panel's "press
// a key" state -> what it means, by a table: Escape cancels, Backspace /
// Delete clears the slot, a modifier alone or a Ctrl / Meta / Alt combo is
// not a key to bind (the game ignores those), anything else binds e.key in
// lower case. Pure.
//   captureOf(e) -> {act: "cancel" | "clear" | "skip" | "bind", key?}
const ACT_OF = Object.freeze({
  escape: "cancel", backspace: "clear", delete: "clear",
  shift: "skip", control: "skip", alt: "skip", meta: "skip", altgraph: "skip",
  capslock: "skip", tab: "skip", dead: "skip", unidentified: "skip", process: "skip",
});

export function captureOf(e){
  const key = String((e && e.key) || "").toLowerCase();
  if (!key) return { act: "skip" };
  if (e.ctrlKey || e.metaKey || e.altKey) return { act: "skip" };
  return Object.hasOwn(ACT_OF, key) ? { act: ACT_OF[key] } : { act: "bind", key };
}
