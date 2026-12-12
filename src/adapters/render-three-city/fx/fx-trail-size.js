// render-three-city/fx/fx-trail-size.js — how big a speed trail is: between its calm size (just
// moving) and its boost size, by boost 0..1 (eased). Writes into o, the live copy of the trail's config
// that its parts read; base is CITY_3D.fx.trail (base.size: { calm, boost } shares of the base numbers).

const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);

/** @param {Object} o the live copy  @param {Object} base CITY_3D.fx.trail  @param {number} boost 0..1 */
export function scaleTrail(o, base, boost) {
  const c = base.size.calm, b = base.size.boost, t = ease(boost), k = (key) => mix(c[key], b[key], t);
  o.widthM[0] = base.widthM[0] * k("width"); o.widthM[1] = base.widthM[1] * k("width");
  o.historyS = base.historyS * k("length");
  o.glow.sizeM = base.glow.sizeM * k("width");
  o.sparks.perS = base.sparks.perS * k("sparks");
  o.streaks.perS = base.streaks.perS * k("streaks");
  return o;
}
