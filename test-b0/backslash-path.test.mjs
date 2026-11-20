// backslash-path.test.mjs — containers-login Task 13, fix round 1: the relay
// refuses (400) any request path with a backslash before it dispatches.
// WHATWG URL reads "\" as "/", so "/x/..\export" would reach /export.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import net from "node:net";

const require = createRequire(import.meta.url);
const http = require("http");
const fs = require("fs");
const { HttpRoutes } = require("../server/http/routes.cjs");

const servers = [];
after(() => { for (const s of servers) s.close(); });

async function serve() {
  const hits = [];
  const routes = new HttpRoutes({ root: process.cwd(), debugOpen: true, pass: "", rooms: null,
                                  mime: {}, fs, clock: { now: () => 0 },
                                  store: { exportPage: async () => { hits.push("export"); return { items: [], next: null }; } } });
  const srv = http.createServer((req, res) => routes.handle(req, res));
  servers.push(srv);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return { port: srv.address().port, hits };
}

// a raw request line (fetch would normalise the backslash away)
const raw = (port, target) => new Promise((res, rej) => {
  const s = net.connect(port, "127.0.0.1", () => s.write("GET " + target + " HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n"));
  let buf = "";
  s.on("data", (b) => { buf += b; });
  s.on("end", () => res(Number(buf.split(" ")[1])));
  s.on("error", rej);
});

test("a raw backslash in the path is a 400, never dispatched", async () => {
  const { port, hits } = await serve();
  for (const t of ["/x/..\\export?section=squares", "/x/..\\debug", "/x\\..\\drop?room=A", "/\\export"]) {
    assert.equal(await raw(port, t), 400, t);
  }
  assert.deepEqual(hits, []);
});

test("an encoded backslash (%5C) is a 400 too", async () => {
  const { port, hits } = await serve();
  assert.equal(await raw(port, "/x/..%5Cexport?section=squares"), 400);
  assert.deepEqual(hits, []);
});
