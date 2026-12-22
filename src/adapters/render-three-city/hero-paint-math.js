// render-three-city/hero-paint-math.js — the boat's paint in numbers (CITY_3D.hero.paint): which colour
// a part takes and how light it is by its height on the hull. No Three.js, no canvas.

/** A part's paint: its own rule.color, or the player's colour css times rule.value; shade: the look's darkness. */
export function paintOf(rule, css, shade) {
  return rule.color === undefined ? { color: css, scale: rule.value * shade } : { color: rule.color, scale: shade };
}

/** A height y between min and max as a share, 0 bottom .. 1 top. */
export function shareOf(y, min, max) {
  return max > min ? Math.min(1, Math.max(0, (y - min) / (max - min))) : 1;
}

/** How light the hull is at a share of its height: fade.bottom up to fade.from, fade.top over fade.to, eased between. */
export function lightAt(share, fade) {
  const t = Math.min(1, Math.max(0, (share - fade.from) / (fade.to - fade.from)));
  return fade.bottom + (fade.top - fade.bottom) * t * t * (3 - 2 * t);
}
