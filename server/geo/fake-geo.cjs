// fake-geo.cjs — a GeoPort over a table { ip: {country, city} }, for tests.
"use strict";
const { checkPlace } = require("./geo-port.cjs");

function FakeGeo(table = {}) {
  return { lookup: (ip) => checkPlace(table[String(ip)]) };
}
module.exports = { FakeGeo };
