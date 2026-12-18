// render-three-city/shadow-quality.js — the quality level's settings
// (src/ports/quality.js) -> the sun's shadows (owner 2026-12-18): on / off,
// the map's side (never above the look's own: a phone's 1024 stays 1024),
// soft or plain filter. Pure, so it is tested without a graphics card;
// stage.js applies it.
//   shadowOf(settings, lookPx) -> {on, px, soft}
export function shadowOf(s, lookPx) {
  return {
    on: s?.shadows !== false,
    px: s?.shadowPx ? Math.min(lookPx, s.shadowPx) : lookPx,
    soft: s?.shadowSoft !== false,
  };
}
