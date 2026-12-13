// carrier-reminder.test.mjs — owner 2026-12-14: a reload's start screen
// knows the carried package. A socket that is identified (IdentityGate's
// onIdentified) and carries a mission gets its window again and its map
// (the destination's pulse); anyone else gets nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { CarrierReminder } = require("../server/mission/carrier-reminder.cjs");
const { IdentityGate } = require("../server/identity/identity-gate.cjs");
const { IdTickets } = require("../server/identity/id-tickets.cjs");

function rig(carrying) {
  const log = [];
  const book = { loaded: true, carriedBy: (cid) => (carrying.has(cid) ? { id: "m1" } : null) };
  const carry = { remind: (cid) => log.push(["remind", cid]) };
  const mapOf = (ws) => ({ t: "map", for: ws.cid });
  const r = new CarrierReminder({ book, carry, mapOf });
  const sock = (cid) => ({ cid, send: (s) => log.push(["send", JSON.parse(s)]) });
  return { log, r, sock, book };
}

test("an identified carrier: its window, then its map", () => {
  const { log, r, sock } = rig(new Set(["p1"]));
  r.onIdentified(sock("p1"));
  assert.deepEqual(log, [["remind", "p1"], ["send", { t: "map", for: "p1" }]]);
});

test("no package, no id, or the book not loaded: nothing", () => {
  const { log, r, sock, book } = rig(new Set(["p1"]));
  r.onIdentified(sock("p2"));
  r.onIdentified(sock(null));
  book.loaded = false;
  r.onIdentified(sock("p1"));
  assert.deepEqual(log, []);
});

test("no map yet (the grid not loaded): the window only", () => {
  const { log, sock } = rig(new Set(["p1"]));
  const r = new CarrierReminder({ book: { loaded: true, carriedBy: () => ({ id: "m1" }) },
                                  carry: { remind: (cid) => log.push(["remind", cid]) }, mapOf: () => null });
  r.onIdentified(sock("p1"));
  assert.deepEqual(log, [["remind", "p1"]]);
});

test("IdentityGate: onIdentified(ws) after a guest or account is accepted, not on a refusal", () => {
  const t = new IdTickets({ key: "k", clock: { now: () => 1000 }, accountTtlMs: 1000, idBytes: 16 });
  const seen = [];
  const gate = new IdentityGate({ tickets: t, rawIds: false, idMax: 40, onIdentified: (ws) => seen.push(ws.cid) });
  const ws = () => ({ send() {} });
  const g = t.issueGuest(), a = t.forAccount("u1");
  gate.onIdent(ws(), { id: g.id, key: g.key, tab: "t1" });
  gate.onIdent(ws(), { id: "u1", key: a.key, tab: "t2" });
  gate.onIdent(ws(), { id: g.id, key: "bad", tab: "" });
  assert.deepEqual(seen, [g.id, "u1"]);
});
