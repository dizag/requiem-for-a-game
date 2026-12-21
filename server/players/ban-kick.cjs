// ban-kick.cjs — kick({clients, ban}) -> number: a new ban's open sockets
// (cid === ban.pid or addr === ban.ip) are told {t:"ident",k:"banned"} and
// closed. An admin socket is never touched; a null ban field matches nothing.
/* players-admin Task 8. */
"use strict";

const OPEN = 1;   // WebSocket.OPEN
const BANNED = JSON.stringify({ t: "ident", k: "banned" });

const same = (banned, has) => !!banned && banned === has;
const REFUSALS = [
  (ws) => ws.admin === true,
  (ws) => ws.readyState !== OPEN,
  (ws, ban) => !same(ban.pid, ws.cid) && !same(ban.ip, ws.addr),
];
const hit = (ws, ban) => !REFUSALS.some((no) => no(ws, ban));

function kick({ clients, ban }) {
  let n = 0;
  for (const ws of clients) {
    if (!hit(ws, ban)) continue;
    ws.send(BANNED); ws.close(); n++;
  }
  return n;
}

module.exports = { kick, BANNED };
