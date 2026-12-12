// city-flight.test.mjs — render-three-city/flight.js: the boat's turn settles on the wanted heading,
// leans into the turn and slides out of it; a long frame is cut short.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startFlight, stepFlight, bobOf } from "../src/adapters/render-three-city/flight.js";
import { CITY_3D } from "../src/config/city-3d.js";

const cfg = CITY_3D.hero.flight;
const fly = (s, want, frames) => { for (let i = 0; i < frames; i++) s = stepFlight(s, want, 1 / 60, cfg); return s; };

test("a turn ends on the wanted heading", () => {
  const s = fly(startFlight(0), Math.PI / 2, 240);
  assert.ok(Math.abs(s.yaw - Math.PI / 2) < 0.01 && Math.abs(s.bank) < 0.01 && Math.abs(s.slip) < 0.1);
});
test("turning left: it leans left and slides right", () => {
  const s = fly(startFlight(0), Math.PI / 2, 12);
  assert.ok(s.rate > 0 && s.bank > 0 && s.slip < 0);
  assert.ok(s.bank <= cfg.maxBankDeg * Math.PI / 180 && -s.slip <= cfg.maxSlipM);
});
test("the short way round across ±π", () => {
  const s = stepFlight(startFlight(Math.PI - 0.1), -Math.PI + 0.1, 1 / 60, cfg);
  assert.ok(s.rate > 0);
});
test("a stalled frame moves no more than maxStepS", () => {
  const s = stepFlight(startFlight(0), 1, 5, cfg);
  assert.equal(s.t, cfg.maxStepS);
  assert.ok(Math.abs(bobOf(s, cfg)) <= cfg.bobM);
});
