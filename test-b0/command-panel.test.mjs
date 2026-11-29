// command-panel.test.mjs — the COMMAND (ghost control) panel redesign
// (spec docs/superpowers/specs/2026-11-29-command-panel-design.md).
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULTS } from "../src/config/numbers.js";

test("config: panel range default and guard half", () => {
  assert.equal(DEFAULTS.CMD_RANGE_DEF, 3);
  assert.equal(DEFAULTS.GUARD_HALF, 3);
  assert.ok(DEFAULTS.CMD_RANGE_DEF >= DEFAULTS.CMD_RANGE_MIN && DEFAULTS.CMD_RANGE_DEF <= DEFAULTS.CMD_RANGE_MAX);
});
