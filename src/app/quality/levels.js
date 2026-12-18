// src/app/quality/levels.js — a quality level -> the drawing's settings
// (src/config/quality.js). Each level lays its keys over the one before it,
// so a new level or a new key is one config line. Pure: the renderer and the
// page read the settings, this knows nothing of them.
//   settingsOf(levels, n) -> {dprCap, shadows, shadowPx, shadowSoft, antialias, lensBlur, detailM}
//   clampLevel(levels, n) -> an integer level in range (a bad n: 0)
//   parseLevel(levels, s) -> the level a string names, or null
//   gpuOf(gpu, settings) -> the look's gpu numbers with the level's antialias
//     (the WebGL context is made once: the page asks with these)
"use strict";

export function clampLevel(levels, n){
  const k = Number(n);
  if (!Number.isFinite(k)) return 0;
  return Math.min(levels.length - 1, Math.max(0, Math.trunc(k)));
}

export function parseLevel(levels, s){
  if (typeof s !== "string" || !/^\d+$/.test(s.trim())) return null;
  const n = Number(s);
  return n < levels.length ? n : null;
}

export function settingsOf(levels, n){
  const out = {};
  for (let i = 0; i <= clampLevel(levels, n); i++) Object.assign(out, levels[i]);
  return Object.freeze(out);
}

export function gpuOf(gpu, s){
  return s && s.antialias === false ? { ...gpu, antialias: false } : gpu;
}
