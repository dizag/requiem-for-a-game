// pick-geo.cjs — pickGeo({path, fs, clock, log}) -> GeoPort: the DB-IP file's
// (DbipGeo over mmdb-lib's Reader, re-checked every GEO_RECHECK_MS) when a
// path is set (PAC_GEO_DB), else NoGeo. mmdb-lib loads only then.
/* players-admin Task 9. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { DbipGeo } = require("./dbip-geo.cjs");
const { NoGeo } = require("./no-geo.cjs");

const pickGeo = ({ path, fs, clock, log }) => (path
  ? DbipGeo({ path, fs, clock, Reader: require("mmdb-lib").Reader, recheckMs: N.GEO_RECHECK_MS, log })
  : NoGeo);

module.exports = { pickGeo };
