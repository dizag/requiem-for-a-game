// home-remind.test.mjs — owner 2026-12-14: the home ask (every socket's
// first word after a reload) answers the home square, then asks the
// mission carrier to send its window again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { messageTable } = require("../server/compose/message-table.cjs");

test("home: the home answer first, then the carrier's reminder", () => {
  const calls = [];
  const t = messageTable({ worldQueries: { onHome: (ws) => calls.push(["home", ws.cid]) },
                           missionCarry: { remind: (cid) => calls.push(["remind", cid]) } });
  t.before.home({ cid: "p1" });
  assert.deepEqual(calls, [["home", "p1"], ["remind", "p1"]]);
});

test("home without a mission carrier: the home answer only", () => {
  const calls = [];
  const t = messageTable({ worldQueries: { onHome: (ws) => calls.push(["home", ws.cid]) } });
  t.before.home({ cid: "p1" });
  assert.deepEqual(calls, [["home", "p1"]]);
});
