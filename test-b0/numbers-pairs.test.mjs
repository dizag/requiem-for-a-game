// numbers-pairs.test.mjs — economy final review M6: config.json's
// mission.distMin is at least 2 and at most mission.distMax; checkConfig
// names a bad pair (the loader throws on it, as on any bad config).
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkConfig, CONFIG, NUMBERS } from "../src/config/numbers.js";

const TABLE = NUMBERS;   // the same at / conv / min / max the loader checks
const withMission = (over) => {
  const c = JSON.parse(JSON.stringify(CONFIG));
  Object.assign(c.mission, over);
  return c;
};

test("M6: today's config passes", () => {
  assert.equal(checkConfig(CONFIG, TABLE), null);
});

test("M6: distMin 1 or distMin > distMax is refused", () => {
  assert.match(checkConfig(withMission({ distMin: 1, distMax: 4 }), TABLE), /mission\.distMin/);
  assert.match(checkConfig(withMission({ distMin: 5, distMax: 4 }), TABLE), /mission\.distMin.*mission\.distMax/);
  assert.equal(checkConfig(withMission({ distMin: 2, distMax: 2 }), TABLE), null);
  assert.equal(checkConfig(withMission({ distMin: 3, distMax: 20 }), TABLE), null);
});
