// alert-end.test.mjs — remote command Task 1: the owner hears when a siege ends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { OwnerAlerts } = require("../server/world/owner-alerts.cjs");
const { RelayEvents } = require("../server/events.cjs");

test("the last attacker out tells the owner alert n 0 and pushes the map", () => {
  const events = new RelayEvents(), calls = [];
  new OwnerAlerts({ events, toCid: (c, m) => calls.push(["toCid", c, m]),
                    pushMap: (c) => calls.push(["pushMap", c]) });
  events.emit("defended", { cid: "O", code: "ABC" });
  assert.deepEqual(calls, [["toCid", "O", { t: "alert", code: "ABC", n: 0 }], ["pushMap", "O"]]);
});
