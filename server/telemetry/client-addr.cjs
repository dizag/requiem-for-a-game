// client-addr.cjs — the client's real address, for the netlog only (the
// limiters keep their own key, server/http/client-key.cjs). Behind a
// trusted proxy (Cloudflare Tunnel, nginx): CF-Connecting-IP, then the
// first X-Forwarded-For hop, else the socket's peer. mode: "masked" (IPv4
// /24, IPv6 /48), "full" or "off". CF-IPCountry rides along when present.
"use strict";

function maskIp(ip) {
  const s = String(ip || "").replace(/^::ffff:/, "");
  if (/^\d+\.\d+\.\d+\.\d+$/.test(s)) return s.split(".").slice(0, 3).join(".") + ".x";
  if (s.includes(":")) {
    // expand "::" first, so the /48 is the first three groups as written in full
    const [head, tail] = s.split("::");
    const hs = head ? head.split(":") : [], ts = tail !== undefined && tail ? tail.split(":") : [];
    const full = tail === undefined ? hs : [...hs, ...Array(Math.max(0, 8 - hs.length - ts.length)).fill("0"), ...ts];
    return full.slice(0, 3).map((g) => (g || "0").toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/48";
  }
  return s ? "?" : "";
}

function header(req, name) {
  const v = req && req.headers ? req.headers[name] : undefined;
  return Array.isArray(v) ? v[0] : v;
}

// trust: true (both), false, or {cf, xff}. CF-* only behind Cloudflare: nginx
// overwrites X-Forwarded-For but passes a CF-Connecting-IP the player sent.
function trustOf(t) {
  return t && typeof t === "object" ? { cf: !!t.cf, xff: !!t.xff } : { cf: !!t, xff: !!t };
}

// -> {ip, via, cc} for the log; ip "" in mode "off"
function realAddrOf(req, { trust = false, mode = "masked" } = {}) {
  const sock = String((req && req.socket && req.socket.remoteAddress) || "");
  const t = trustOf(trust);
  let ip = sock, via = "socket";
  const cf = t.cf ? header(req, "cf-connecting-ip") : "";
  const xff = t.xff ? header(req, "x-forwarded-for") : "";
  if (cf) { ip = String(cf).trim(); via = "cf"; }
  else if (xff) { ip = String(xff).split(",")[0].trim(); via = "xff"; }
  const cc = t.cf ? String(header(req, "cf-ipcountry") || "") : "";
  const out = mode === "off" ? "" : mode === "full" ? ip.replace(/^::ffff:/, "") : maskIp(ip);
  return cc ? { ip: out, via, cc } : { ip: out, via };
}

module.exports = { realAddrOf, maskIp };
