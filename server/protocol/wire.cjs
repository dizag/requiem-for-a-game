// wire.cjs — the relay's small stateless wire helpers: a refusal before
// the room ({t:"refused"}: refuse), a refusal in the bundle's place
// ({t:"C", refused:true}: refuseC) and the relay's own X to a room (sendX).
/* SOLID split Task 13: these were closure functions of startServer; they
   hold no state, so every class that sends them takes these functions. */
"use strict";

/* Отказите са ключове на езиковия файл (src/lang/en.js, Lang T3): релето
   не носи текст за играча, страницата превежда t(key, args). {t:"refused"}
   е отказ преди стаята; {t:"C", refused:true} — отказ на мястото на
   бундъла (клиентите гледат m.refused, за да не го вземат за свят). */
const keyed = (key, args) => (args ? { key: key, args: args } : { key: key });
const refuse = (ws, key, args) =>
  ws.send(JSON.stringify({ t: "refused", ...keyed(key, args) }));
// `extra` goes on top (seat states: a resume refusal carries its `state`)
const refuseC = (ws, key, args, extra) =>
  ws.send(JSON.stringify({ t: "C", refused: true, ...keyed(key, args), ...extra }));

// world-map Task 8: the relay's own X to the seated pages (as a page's X
// goes: not to a free seat that is no taker) and the watchers; `but` is
// the socket that has it already (in its bundle), or null
function sendX(r, tick, seat, c, but) {
  const out = JSON.stringify({ t: "X", tick: tick, seat: seat, c: c });
  for (const p of r.players) {
    if (!p || p === but || p.readyState !== 1) continue;
    if (r.free && r.free.has(p.__idx) && !(r.takers && r.takers.has(p.__idx))) continue;
    p.send(out);
  }
  for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(out);
}

module.exports = { keyed, refuse, refuseC, sendX };
