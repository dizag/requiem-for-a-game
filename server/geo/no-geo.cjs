// no-geo.cjs — the GeoPort that knows nothing (no database configured).
"use strict";
const { NO_LOAD } = require("./geo-port.cjs");
const NoGeo = Object.freeze({ ...NO_LOAD, lookup: () => null });
module.exports = { NoGeo };
