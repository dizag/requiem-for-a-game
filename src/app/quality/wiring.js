// src/app/quality/wiring.js — the automatic quality's glue (owner 2026-12-18:
// the 3D city is heavy on older machines). It wraps the renderer: each
// frame() the game draws notes the gap since the last one into the monitor
// (monitor.js), so only frames of the game count (the lobby draws none: its
// long gap starts a new window). When the monitor steps, the new level is
// kept (store.js) and its settings (levels.js) go to `apply`, the page's
// one place that hands them to whoever draws. It never touches the world,
// the net or the View: the renderer's frame() gets exactly what it got.
//   wireQuality({render, levels, monitor, store, now, apply}) -> {render, settings(), level()}
//   monitor: src/ports/quality.js QualityMonitor, or null (a forced level: no steps)
"use strict";
import { settingsOf } from "./levels.js";

export function wireQuality({ render, levels, monitor, store, now, apply }){
  let level = store.level, settings = settingsOf(levels, level), last = 0;

  function note(){
    const t = now();
    const gap = last ? t - last : 0;
    last = t;
    if (!monitor || !gap) return;
    const next = monitor.frame(gap);
    if (next === null || next === level) return;
    level = next; settings = settingsOf(levels, level);
    store.save(level);
    apply(settings, level);
  }

  const metered = { ...render, frame(view, alpha, extras){ note(); return render.frame(view, alpha, extras); } };
  return { render: metered, settings: () => settings, level: () => level };
}
