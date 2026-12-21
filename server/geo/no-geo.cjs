// no-geo.cjs — the GeoPort that knows nothing (no database configured).
"use strict";
const NoGeo = Object.freeze({ lookup: () => null });
module.exports = { NoGeo };
