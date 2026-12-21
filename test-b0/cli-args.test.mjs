// cli-args.test.mjs — players-admin Task 7 fix round 1: the data tools' one
// argument parser, exit codes and ExitError (tools/cli-args.cjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { EXIT, ExitError, parseArgs } = require("../tools/cli-args.cjs");
const USAGE = "usage: t --in <f> [--confirm]";
const parse = parseArgs({ flags: { "--in": "in", "--out": "out" }, switches: { "--confirm": "confirm" },
                          required: ["in"], usage: USAGE });
const refused = (argv) => assert.throws(() => parse(argv), (e) => e instanceof ExitError && e.code === EXIT.FAIL
                                                                  && e.message === USAGE);

test("flags take a value, switches default to false, order is free", () => {
  assert.deepEqual(parse(["--in", "a"]), { confirm: false, in: "a" });
  assert.deepEqual(parse(["--confirm", "--out", "o", "--in", "a"]), { confirm: true, out: "o", in: "a" });
});

test("an unknown flag, a flag without a value or a missing required key is the usage, never the value", () => {
  refused(["--in", "a", "--pass", "hunter2"]);
  refused(["--in"]);
  refused(["--out", "o"]);
  refused([]);
});

test("the exit codes", () => {
  assert.deepEqual({ ...EXIT }, { OK: 0, FAIL: 1, NO_PASS: 2, NO_PROJECT: 2, HTTP: 3, BUDGET: 3 });
});
