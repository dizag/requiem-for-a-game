// src/adapters/net-relay/relay-protocol.js — the relay protocol's fixed
// limits and message sets the page side mirrors (net-server.js), the
// economy messages a page sends (ECON_OUT) and the player's own ones (ID_OUT).
"use strict";

export const X_HORIZON = 40;      // net-server.js: X window (top, top+40]
export const X_PER_TICK = 4;      // net-server.js: at most 4 X per seat per tick
export const CMD_MAX = 1024;      // net-server.js: bytes of the X message
export const TOP_JUMP = 40;       // net-server.js: the frontier moves at most 40
export const SNAP_MAX = 65536;    // net-server.js: JSON of snap.data (Task 9)
export const PROTO = 1;           // net-server.js: the net protocol version (§6.9)

// net-server.js RELAY_ONLY (world-map Task 8): commands only the relay
// stamps — the entrant's portalIn; economy Task 5: the mission's package
// cmds (pkgPlace, pkgDrop, pkgClear, carry) and the shop's kit / give;
// maze tempo Task 5: the maze's tempo.
// A page never sends one. The same list as server/config/relay-limits.cjs.
export const RELAY_ONLY = new Set(["portalIn", "pkgPlace", "pkgDrop", "pkgClear", "carry", "kit", "give", "tempo", "baitSet", "baitClear", "packTake"]);
export const relayOnly = (c) => !!c && typeof c === "object" && RELAY_ONLY.has(c.k);

export const enc = new TextEncoder();

/* world-map Task 9 / final review (R14): the owner's transit signals —
   transit (one passes my maze), transitEnd (it left), transitOff (my
   truceOff for it landed in a tick) */
export const TRANSIT_T = new Set(["transit", "transitEnd", "transitOff"]);

/* economy Task 14 (F14): the shop and the owner's fee. The relay's answers
   {t:"shop"} and {t:"fee"} go to the app (a room's onSignal, the lobby
   line's onMsg); economy Task 15: so does the taker's {t:"mission"}
   (the relay sends it to every socket of the taker). ECON_OUT builds
   what the page sends — {t:"shop"}, {t:"buy", item, n}, {t:"fee", code,
   fee} — or null for a bad argument. Maze tempo Task 8: the owner's tempo
   slider, {t:"tempo", code} (a read) and {t:"tempo", code, v} (a set);
   the relay's {t:"tempo"} answer goes the same way. Market part 2 T6: the
   poster's {t:"courier", id, why} (a courier job ended) goes the same way.
   Owner 2026-12-19: so does my balance, {t:"wallet", points}. */
export const ECON_T = new Set(["shop", "fee", "mission", "tempo", "bait", "market", "courier", "wallet"]);
const isCode = (code) => typeof code === "string" && !!code;
const atLeast = (v, lo) => Number.isSafeInteger(v) && v >= lo;
// maze tempo Task 8: by "a value came along" — the owner's set, or a read
const TEMPO_OUT = {
  true:  (code) => ({ t: "tempo", code: code }),
  false: (code, v) => (Number.isFinite(v) ? { t: "tempo", code: code, v: v } : null),
};
// ghost-command Task 6: the owner's bait, {t:"bait", code, type, x, y} (put
// one item down) or {t:"bait", code, clear:true}; the answer is {t:"bait",
// code, ok:true} or {t:"bait", code, refused:key}. By "a clear".
const cellOk = (n) => Number.isSafeInteger(n) && n >= 0;
const BAIT_OUT = {
  true:  (code) => ({ t: "bait", code: code, clear: true }),
  false: (code, i) => (typeof i.type === "string" && i.type && cellOk(i.x) && cellOk(i.y)
                       ? { t: "bait", code: code, type: i.type, x: i.x, y: i.y } : null),
};
// owner 2026-12-08: the fee slider's read {t:"fee", code} or set {t:"fee", code, fee}
const FEE_OUT = {
  true:  (code) => ({ t: "fee", code: code }),
  false: (code, v) => (Number.isFinite(v) ? { t: "fee", code: code, fee: v } : null),
};
/* players-admin Task 5: the player's own messages — {t:"nick", value} (the
   relay cleans and keeps the nick; its answer {t:"nick", k} needs no
   handling) — or null for a bad argument. */
export const ID_OUT = {
  nick: (v) => (typeof v === "string" ? { t: "nick", value: v } : null),
};
export const ECON_OUT = {
  shop: () => ({ t: "shop" }),
  buy: (item, n) => (typeof item === "string" && Number.isSafeInteger(n) && n > 0 ? { t: "buy", item: item, n: n } : null),
  // owner 2026-12-08: the fee is a slider too, so like the tempo {t:"fee", code} is a read
  fee: (code, v) => (isCode(code) ? FEE_OUT[v === undefined](code, v) : null),
  tempo: (code, v) => (isCode(code) ? TEMPO_OUT[v === undefined](code, v) : null),
  // Market T7: marketIn steps onto market `code` from `from` through `side`; market asks the state; swap is one swap
  marketIn: (code, from, side) => (isCode(code) && isCode(from) && isCode(side) ? { t: "marketIn", code: code, from: from, side: side } : null),
  market: () => ({ t: "market" }),
  swap: (give, take, cost) => (isCode(give) && isCode(take) && Number.isSafeInteger(cost) && cost >= 0 ? { t: "swap", give: give, take: take, cost: cost } : null),
  bait: (code, i) => (isCode(code) && i ? BAIT_OUT[i.clear === true](code, i) : null),
  // Market part 2 T6: the missions at the market (server/market/mission-sale.cjs, courier.cjs)
  sellMission: (price) => (atLeast(price, 1) ? { t: "sellMission", price: price } : null),
  unsellMission: () => ({ t: "unsellMission" }),
  buyMission: (id, price) => (isCode(id) && atLeast(price, 0) ? { t: "buyMission", id: id, price: price } : null),
  takeCourier: (id) => (isCode(id) ? { t: "takeCourier", id: id } : null),
  postCourier: (dest, type, n, reward) => (dest && atLeast(dest.x, 0) && atLeast(dest.y, 0) && isCode(type) && atLeast(n, 1) && atLeast(reward, 0)
    ? { t: "postCourier", dest: { x: dest.x, y: dest.y }, type: type, n: n, reward: reward } : null),
};

// players-admin T8 fix round 1: the relay's {t:"ident", k} replies that end a
// line for good (no reconnect, nothing held is sent), each with the text key
// the room's net dies with: a newer tab of this id took over, or the owner
// banned this id or connection. The ONE list: relay-presence, relay-inbox,
// relay-ident and the account line all read it.
export const IDENT_END = Object.freeze({ elsewhere: "net.elsewhere", banned: "net.banned" });
export const endsLine = (m) => !!m && typeof m.k === "string" && Object.hasOwn(IDENT_END, m.k);
