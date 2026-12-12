// render-three-city/palette-math.js — how one palette repaints one colour of a building's
// colour map. Pure numbers: no Three.js, no canvas.

/**
 * One pixel {r, g, b} (0..255) through palette p: {hueDeg, sat, lift, tint, tintShare}.
 * hueDeg turns the colour wheel, sat scales the saturation, lift pulls the lightness toward
 * white (pastel), tint (0xRRGGBB) is mixed in by tintShare. Greys keep their hue-less look.
 */
export function repaint(r, g, b, p) {
  let [h, s, l] = toHsl(r / 255, g / 255, b / 255);
  h = (h + (p.hueDeg ?? 0) / 360 + 1) % 1;
  s = Math.min(1, s * (p.sat ?? 1));
  l = l + (1 - l) * (p.lift ?? 0);
  const [r2, g2, b2] = toRgb(h, s, l), k = p.tintShare ?? 0, t = p.tint ?? 0xffffff;
  const mix = (c, tc) => Math.round(255 * (c * (1 - k) + (tc / 255) * k));
  return [mix(r2, (t >> 16) & 255), mix(g2, (t >> 8) & 255), mix(b2, t & 255)];
}

/**
 * How much pixel {r, g, b} (0..255) is one of a model's accent colours, the parts that take the
 * wearer's own colour (a ghost's): 0 not at all .. 1 fully. Saturated (HSV) over a.sat, bright over
 * a.minV, its hue between a.hueFrom and a.hueTo degrees; each edge eased over a.soft (a share of
 * saturation / brightness, a.soft * 60 degrees of hue), so the paint has no hard cut.
 */
export function accentShare(r, g, b, a) {
  const max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, d = max - min;
  if (max === 0 || d === 0) return 0;
  const h = toHsl(r / 255, g / 255, b / 255)[0] * 360, w = a.soft * 60;
  const ramp = (x, from, width) => Math.min(1, Math.max(0, (x - from) / width + 0.5));
  return ramp(d / max, a.sat, a.soft) * ramp(max, a.minV, a.soft) * ramp(h, a.hueFrom, w) * ramp(-h, -a.hueTo, w);
}

/**
 * Pixel {r, g, b} repainted in colour tint (0xRRGGBB) by share k (0..1, accentShare), keeping its
 * own light and shade (HSV value).
 */
export function retint(r, g, b, tint, k = 1) {
  const v = Math.max(r, g, b) / 255, t = [(tint >> 16) & 255, (tint >> 8) & 255, tint & 255];
  const tv = Math.max(...t) || 1, own = [r, g, b];
  return t.map((c, i) => Math.round(own[i] + (c / tv * v * 255 - own[i]) * k));
}

/** Which zone a block is in: its distance from the board's centre, 0 middle .. 1 corner. */
export function zoneOf(zones, cx, cy, cols, rows) {
  const d = Math.hypot((cx - cols / 2) / (cols / 2), (cy - rows / 2) / (rows / 2)) / Math.SQRT2;
  return zones.find((z) => d <= z.upTo) ?? zones[zones.length - 1];
}

/** A name from {name: weight} by a steady 0..1 value u. */
export function weighted(mix, u) {
  const names = Object.keys(mix), total = names.reduce((s, n) => s + mix[n], 0);
  let at = u * total;
  for (const n of names) { at -= mix[n]; if (at < 0) return n; }
  return names[names.length - 1];
}

function toHsl(r, g, b) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function toRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs((h * 6) % 2 - 1)), m = l - c / 2;
  const [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h * 6) % 6];
  return [r + m, g + m, b + m];
}
