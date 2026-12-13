// src/app/city-look.js — the 3D city's config for the look the address asks for (?look=, city-looks.js):
// the look's changes laid over CITY_3D. Objects merge key by key; anything else (a number, a list,
// null) replaces. An unknown or missing look is the fallback one. Pure: no DOM.

/** @param {Object} base CITY_3D  @param {Object} looks CITY_LOOKS  @param {string|null} name  @returns {{name:string, config:Object}} */
export function cityLook(base, looks, name, { phone = false } = {}) {
  const key = name in looks.list ? name : looks.fallback, config = overlay(base, looks.list[key]);
  return { name: key, config: phone && config.phone ? overlay(config, config.phone) : config };   // a phone: lighter (CITY_3D.phone, a look may change it)
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** A new object: base with over's keys laid on, deep for objects. */
function overlay(base, over) {
  if (!isObj(base) || !isObj(over)) return over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? overlay(base[k], v) : v;
  return out;
}
