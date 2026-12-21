// geo-port.cjs — the GeoPort contract:
//   lookup(ip) -> {country, city} | null   synchronous, never touches the disk
//   start()    -> Promise                  the first load (never rejects; lookup is null until it is done)
//   stop()                                 its timers end
// country is an ISO code, city may be "".
// Adapters: DbipGeo (the DB-IP City Lite file), FakeGeo (a table), NoGeo (nothing).
"use strict";

// a valid place, or null — whatever the adapter handed over
function checkPlace(v) {
  if (!v || typeof v !== "object") return null;
  if (typeof v.country !== "string" || !v.country) return null;
  if (typeof v.city !== "string") return null;
  return { country: v.country, city: v.city };
}

// start/stop of an adapter that loads nothing
const NO_LOAD = Object.freeze({ start: () => Promise.resolve(), stop: () => {} });

module.exports = { checkPlace, NO_LOAD };
