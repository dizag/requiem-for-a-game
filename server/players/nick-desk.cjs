// nick-desk.cjs — NickDesk: a player's own nickname over the socket,
// {t:"nick", value} -> {t:"nick", k:"ok", nick} | {t:"nick", k:"bad"} |
// {t:"nick", k:"busy"}. A refusal table, in order: a socket that is not
// identified is dropped (no reply); past perMin in a minute (per player,
// RateLimiter) is "busy"; a value cleanNick refuses is "bad". Otherwise the
// cleaned nick is the player's (PlayerDirectory.setNick under ws.cid and
// ws.kind). Nothing here logs.
/* players-admin Task 5. */
"use strict";
const { cleanNick } = require("./nick-rule.cjs");
const { RateLimiter } = require("../http/rate-limiter.cjs");

const reply = (ws, msg) => ws.send(JSON.stringify({ t: "nick", ...msg }));
const drop = () => {};
// the socket's kind -> the row's kind (a raw-id socket has none: a guest)
const KINDS = { account: "account" };

// [when(desk, ws, nick) -> refused?, then(ws)]; the first that matches answers
const REFUSALS = [
  [(d, ws) => !ws.cid, drop],
  [(d, ws) => !d.limiter.allow(ws.cid), (ws) => reply(ws, { k: "busy" })],
  [(d, ws, nick) => nick === null, (ws) => reply(ws, { k: "bad" })],
];

class NickDesk {
  constructor({ directory, perMin, clock }) {
    this.directory = directory;                         // PlayerDirectory: setNick
    this.limiter = new RateLimiter({ clock, perMin });  // keyed by the player's id
  }

  onNick(ws, m) {
    const nick = cleanNick(m && m.value);
    const refusal = REFUSALS.find(([when]) => when(this, ws, nick));
    if (refusal) { refusal[1](ws); return; }
    this.directory.setNick(ws.cid, nick, KINDS[ws.kind] || "guest");
    reply(ws, { k: "ok", nick });
  }
}

module.exports = { NickDesk };
