// src/app/quality/store.js — the quality level kept per browser (owner
// 2026-12-18): what the monitor last chose is in localStorage, so a slow
// machine starts at its level (and antialias off, which only a new page
// load can apply, takes effect). ?quality=0..3 in the page address forces a
// level and stops the automatic steps. A blocked, full or broken storage
// starts at 0. src/ports/quality.js QualityStore.
//   createQualityStore({storage, key, levels, asked}) -> {level, forced, save(n)}
//   asked: the ?quality= value (a string) or null
"use strict";
import { clampLevel, parseLevel } from "./levels.js";

export function createQualityStore({ storage, key, levels, asked }){
  const force = parseLevel(levels, asked);
  let kept = 0;
  try { kept = clampLevel(levels, storage ? storage.getItem(key) ?? 0 : 0); } catch (e){ kept = 0; }
  return {
    level: force ?? kept,
    forced: force !== null,
    save(n){
      if (force !== null) return;
      try { if (storage) storage.setItem(key, String(clampLevel(levels, n))); } catch (e){}
    },
  };
}
