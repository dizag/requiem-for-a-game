// ident-proxy.test.mjs — containers-login Task 13 (ruling 2): behind nginx
// the /ident limiter keys on the first X-Forwarded-For hop when HttpRoutes
// gets trustProxy (PAC_TRUST_PROXY=1, read in net-server.js only), falling
// back to the socket address; without it, the socket address as before.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const http = require("http");
const fs = require("fs");
const { HttpRoutes } = require("../server/http/routes.cjs");

const servers = [];
after(() => { for (const s of servers) s.close(); });

async function serve(trustProxy) {
  const keys = [];
  const idents = { limiter: { allow: (k) => { keys.push(k); return true; } },
                   tickets: { issueGuest: () => ({ id: "g", key: "k" }) } };
  const routes = new HttpRoutes({ root: process.cwd(), debugOpen: false, pass: "", rooms: null,
                                  mime: {}, fs, clock: { now: () => 0 }, idents, trustProxy });
  const srv = http.createServer((req, res) => routes.handle(req, res));
  servers.push(srv);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const post = (headers) => fetch("http://127.0.0.1:" + srv.address().port + "/ident",
                                  { method: "POST", headers }).then((r) => r.status);
  return { keys, post };
}

test("trustProxy: the limiter keys on the first X-Forwarded-For hop", async () => {
  const { keys, post } = await serve(true);
  assert.equal(await post({ "x-forwarded-for": "203.0.113.7, 10.0.0.2" }), 200);
  assert.equal(await post({ "x-forwarded-for": " 198.51.100.4 " }), 200);
  assert.equal(await post({}), 200);   // no header: the socket address
  assert.deepEqual(keys.slice(0, 2), ["203.0.113.7", "198.51.100.4"]);
  assert.match(keys[2], /127\.0\.0\.1/);
});

test("no trustProxy: X-Forwarded-For is ignored, the socket address as before", async () => {
  const { keys, post } = await serve(undefined);
  assert.equal(await post({ "x-forwarded-for": "203.0.113.7" }), 200);
  assert.match(keys[0], /127\.0\.0\.1/);
});
