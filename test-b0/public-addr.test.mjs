// public-addr.test.mjs — final fix wave I1 (guard): isPublicAddr says whether
// an address can name one player on the internet. Empty, private, loopback,
// link-local, unspecified and anything that is not an IP are not public.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { isPublicAddr } = require("../server/players/public-addr.cjs");

test("public v4 and v6 addresses (also v4-mapped) are public", () => {
  for (const a of ["1.1.1.1", "5.5.5.5", "203.0.113.10", "172.32.0.1", "::ffff:8.8.8.8", "2a01:4f8::1"])
    assert.equal(isPublicAddr(a), true, a);
});

test("empty, private, loopback, link-local, unspecified and non-IP are not public", () => {
  for (const a of ["", null, undefined, 7, "10.0.0.7", "172.16.0.1", "172.31.255.255", "192.168.1.2",
                   "127.0.0.1", "::ffff:127.0.0.1", "::ffff:172.18.0.3", "169.254.1.1", "0.0.0.0",
                   "::1", "::", "fe80::1", "FE80::abcd", "fd12:3456::1", "fc00::1", "not-an-ip"])
    assert.equal(isPublicAddr(a), false, String(a));
});
