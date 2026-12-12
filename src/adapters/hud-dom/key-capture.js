// src/adapters/hud-dom/key-capture.js — a keydown in the Settings panel's "press
// a key" state -> what it means, by a table: Escape cancels, Backspace /
// Delete clears the slot, a modifier alone or a Ctrl / Meta / Alt combo is
// not a key to bind (the game ignores those), anything else binds e.key in
// lower case. Pure. A letter outside a-z / 0-9 (a Bulgarian layout's "в")
// binds the key's place instead ("w"), the key the game will hear (bind-index.js).
//   captureOf(e) -> {act: "cancel" | "clear" | "skip" | "bind", key?}
import { physicalKey } from "../input-keys/bind-index.js";

const ACT_OF = Object.freeze({
  escape: "cancel", backspace: "clear", delete: "clear",
  shift: "skip", control: "skip", alt: "skip", meta: "skip", altgraph: "skip",
  capslock: "skip", tab: "skip", dead: "skip", unidentified: "skip", process: "skip",
});

const LATIN = /^[a-z0-9]$/;
export function captureOf(e){
  const key = String((e && e.key) || "").toLowerCase();
  if (!key) return { act: "skip" };
  if (e.ctrlKey || e.metaKey || e.altKey) return { act: "skip" };
  if (Object.hasOwn(ACT_OF, key)) return { act: ACT_OF[key] };
  const place = key.length === 1 && !LATIN.test(key) ? physicalKey(e) : null;
  return { act: "bind", key: place === null ? key : place };
}
