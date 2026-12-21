// public-addr.cjs — isPublicAddr(addr): true when addr is an IP that can name
// one player on the internet. Empty, not an IP, private (10/8, 172.16/12,
// 192.168/16, fc00::/7), loopback (127/8, ::1), link-local (169.254/16,
// fe80::/10) and unspecified (0.0.0.0, ::) are not: behind a proxy or a
// tunnel such an address is everyone's (final fix wave I1, the guard of a
// player+IP ban). A v4-mapped v6 (::ffff:a.b.c.d) is judged as its v4.
"use strict";
const net = require("net");

// v4: [first octet, second octet low, second octet high] -> not public
const V4_NOT_PUBLIC = [
  (a) => a[0] === 0, (a) => a[0] === 10, (a) => a[0] === 127,
  (a) => a[0] === 169 && a[1] === 254,
  (a) => a[0] === 172 && a[1] >= 16 && a[1] <= 31,
  (a) => a[0] === 192 && a[1] === 168,
];
// v6 (lower case, no zone): -> not public
const V6_NOT_PUBLIC = [
  (s) => s === "::" || s === "::1",
  (s) => /^fe[89ab][0-9a-f]?:/.test(s),   // fe80::/10
  (s) => /^f[cd][0-9a-f]{0,2}:/.test(s),  // fc00::/7
];

const v4Public = (ip) => { const a = ip.split(".").map(Number); return !V4_NOT_PUBLIC.some((no) => no(a)); };
const v6Public = (ip) => !V6_NOT_PUBLIC.some((no) => no(ip));
const KIND = { 4: v4Public, 6: v6Public };

function isPublicAddr(addr) {
  if (typeof addr !== "string" || addr === "") return false;
  const ip = addr.toLowerCase().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/, "");
  const kind = net.isIP(ip);
  return Object.hasOwn(KIND, kind) ? KIND[kind](ip) : false;
}

module.exports = { isPublicAddr };
