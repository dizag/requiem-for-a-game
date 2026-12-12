// client-log-route.test.mjs — POST /client-log prints the page's lines only when on (owner 2026-12-12)
import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
const { clientLog } = createRequire(import.meta.url)("../server/http/client-log.cjs");

const call = (h, method, body) => {
  const req = new EventEmitter(); req.method = method; req.socket = { remoteAddress: "1.2.3.4" };
  const res = { code: 0, writeHead(c){ this.code = c; }, end(){} };
  h(req, res); req.emit("data", body); req.emit("end");
  return res.code;
};

test("on: each line printed with id and address", () => {
  const out = [], h = clientLog({ on: true, say: (l) => out.push(l) });
  assert.equal(call(h, "POST", JSON.stringify({ id: "AB", lines: ["one", "two"] })), 204);
  assert.deepEqual(out, ["[клиент AB 1.2.3.4] one", "[клиент AB 1.2.3.4] two"]);
});

test("off: 404 and nothing printed; too big: 413", () => {
  const out = [];
  assert.equal(call(clientLog({ on: false, say: (l) => out.push(l) }), "POST", "{}"), 404);
  assert.equal(call(clientLog({ on: true, maxBytes: 10, say: (l) => out.push(l) }), "POST", "x".repeat(50)), 413);
  assert.deepEqual(out, []);
});
