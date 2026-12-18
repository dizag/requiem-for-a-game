// src/adapters/net-link/link-codec.js — the datagram envelope of the frame
// link (UDP plan §3), one job: build and read it. Pure; shared by the page
// and the relay (server/link requires it).
//   {q, f, a?, m?}
//   q  the link's own datagram number (1, 2, …) — loss statistics only;
//   f  the fence: how many WebSocket messages the sender had sent to the
//      receiver when it sent this datagram (see link-fence.js);
//   a  relay -> page only: the relay's proven frontier of the page's seat
//      (every tick <= a is archived and a <= the seat's top);
//   m  one frame I / F / N / p / H, exactly as it would go on the socket
//      (absent in a bare ack).
// The codes stay JSON (60-250 B a frame); a datagram over DGRAM_MAX bytes
// is never built — the caller sends that frame on the WebSocket.
"use strict";

export const DGRAM_MAX = 1200;
export const FRAME_T = new Set(["I", "F", "N", "p", "H"]);
const enc = new TextEncoder();
const nat = (v) => Number.isInteger(v) && v >= 0;

/** q, f, a (an integer or null), mStr (a frame's JSON or null) -> the
    datagram's text, or null when it is over DGRAM_MAX bytes */
export function wrapFrame(q, f, a, mStr) {
  let s = '{"q":' + q + ',"f":' + f;
  if (Number.isInteger(a)) s += ',"a":' + a;
  if (mStr != null) s += ',"m":' + mStr;
  s += "}";
  return enc.encode(s).length > DGRAM_MAX ? null : s;
}

/** a frame object m -> the datagram's text (or null), as wrapFrame */
export function encodeEnv(env) {
  return wrapFrame(env.q, env.f, env.a, env.m === undefined ? null : JSON.stringify(env.m));
}

/** text (or bytes) -> {q, f, a?, m?}, or null for anything malformed: a
    bad number, a frame of another type, a datagram over DGRAM_MAX */
export function decodeEnv(data) {
  const s = typeof data === "string" ? data : (data && data.toString ? data.toString() : "");
  if (!s || s.length > DGRAM_MAX * 4 || enc.encode(s).length > DGRAM_MAX) return null;
  let o; try { o = JSON.parse(s); } catch (e) { return null; }
  if (!o || typeof o !== "object" || !nat(o.q) || !nat(o.f)) return null;
  const env = { q: o.q, f: o.f };
  if (o.a !== undefined) { if (!Number.isInteger(o.a)) return null; env.a = o.a; }
  if (o.m !== undefined) {
    if (!o.m || typeof o.m !== "object" || !FRAME_T.has(o.m.t)) return null;
    env.m = o.m;
  }
  return env;
}
