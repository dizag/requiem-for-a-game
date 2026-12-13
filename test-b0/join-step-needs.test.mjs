// join-step-needs.test.mjs — final review I2: each join step gets only the
// deps its module's NEEDS names for it, not the whole JoinFlow. The source
// of each steps-*.cjs uses exactly the deps its steps declare; JoinFlow
// hands each step a frozen object of just those, and a missing one fails
// when JoinFlow is built, not when a join first runs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { JoinFlow } = require("../server/join/join-flow.cjs");
const { STEPS, NEEDS_OF } = require("../server/join/steps.cjs");

const MODULES = ["steps-entry", "steps-envelope", "steps-room", "steps-new-room", "steps-seat"];
const usedIn = (src) => new Set([...src.matchAll(/\bf\.(\w+)/g)].map((m) => m[1]));
const ALL = [...new Set(Object.values(NEEDS_OF).flat())].sort();
const pool = () => ({
  ...Object.fromEntries(ALL.map((n) => [n, { name: n }])),
  transits: { settleTransit: () => {} },
});
const senders = { refuse: () => {}, refuseC: () => {} };

test("every step declares its needs, and only the steps do", () => {
  assert.deepEqual(Object.keys(NEEDS_OF).sort(), STEPS.map((s) => s.name).sort());
  assert.ok(Object.isFrozen(NEEDS_OF));
  // the chain's whole pool: 34 deps, none of them the refusal senders (clans part 2: feeOf went to PortalEntry.transitFee;
  // owner 2026-12-13: gameNums, the admin's game numbers)
  assert.equal(ALL.length, 34);
});

test("each module's source uses exactly the deps its steps declare", () => {
  let seen = 0;
  for (const mod of MODULES) {
    const M = require("../server/join/" + mod + ".cjs");
    const declared = new Set(Object.values(M.NEEDS).flat());
    const used = usedIn(readFileSync(new URL("../server/join/" + mod + ".cjs", import.meta.url), "utf8"));
    assert.deepEqual([...used].sort(), [...declared].sort(), mod);
    for (const name of Object.keys(M.NEEDS)) {
      const step = STEPS.find((s) => s.name === name);
      const own = usedIn(step.run.toString());
      assert.deepEqual([...own].filter((n) => !M.NEEDS[name].includes(n)), [], name);
      seen++;
    }
  }
  assert.equal(seen, STEPS.length);
});

test("JoinFlow gives each step a frozen object of just its needs", () => {
  const got = new Map();
  const steps = STEPS.map((s) => ({ name: s.name, kind: s.kind,
                                     run: (ctx, deps) => { got.set(s.name, deps); return null; } }));
  const p = pool();
  const flow = new JoinFlow({ steps, ...senders, ...p });
  flow.onJoin({ cid: "c" }, { t: "join" });
  assert.equal(got.size, STEPS.length);
  for (const [name, deps] of got) {
    assert.ok(Object.isFrozen(deps), name);
    assert.deepEqual(Object.keys(deps).sort(), [...NEEDS_OF[name]].sort(), name);
    for (const n of NEEDS_OF[name]) assert.equal(deps[n], p[n], name + "." + n);
  }
  assert.equal(flow.registry, undefined);   // no bag on the flow itself
});

test("a missing dep fails when JoinFlow is built", () => {
  for (const gone of ["registry", "maxN", "lockstep"]) {
    const p = pool();
    delete p[gone];
    assert.throws(() => new JoinFlow({ steps: STEPS, ...senders, ...p }), new RegExp("needs " + gone));
  }
  assert.throws(() => new JoinFlow({ steps: STEPS, ...pool() }), /refuse/);
  assert.throws(() => new JoinFlow({ steps: [{ name: "odd", kind: "act", run: () => null }],
                                     ...senders, ...pool() }), /odd declares no NEEDS/);
  assert.throws(() => new JoinFlow({ steps: STEPS, ...senders, ...pool(), regsitry: {} }),
                /no step needs regsitry/);
});
