// fake-geo.cjs — a GeoPort over a table { ip: {country, city} }, for tests.
"use strict";
const { checkPlace, NO_LOAD } = require("./geo-port.cjs");

function FakeGeo(table = {}) {
  return { ...NO_LOAD, lookup: (ip) => checkPlace(table[String(ip)]) };
}
module.exports = { FakeGeo };
