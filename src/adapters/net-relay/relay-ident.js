// src/adapters/net-relay/relay-ident.js — the socket's identity hook
// (containers-login Task 10): {t:"ident"} first on open, the reply handling.
"use strict";
import { endsLine } from "../../ports/ident-end.js";

// containers-login Task 10 (D1): with o.ident() -> the page's {id, key,
// tab}, every socket says {t:"ident", ...} first on open (sent straight,
// never logged: it holds the key); the relay's {t:"ident", k} reply goes to
// o.onIdent(m), and a true return says ident again on that socket. When
// o.waitReply() is true (an account, whose ticket may have expired) the
// socket's next messages wait for the settled answer (fix round 1);
// a reply that ends the line (IDENT_END: "elsewhere", "banned") drops
// them. Without o.ident nothing is sent and nothing waits
// (today's way). The logic is src/app/identity/.
export function identHook(o) {
  const ident = typeof o.ident === "function" ? o.ident : null;
  const onIdent = typeof o.onIdent === "function" ? o.onIdent : () => false;
  const waitReply = typeof o.waitReply === "function" ? o.waitReply : () => false;
  const held = new Map();                 // socket -> what it sends after ident
  const say = (ws) => {
    try { ws.send(JSON.stringify({ t: "ident", ...ident() })); } catch (e) {}
  };
  // on open: ident first, then rest() — now, or after the answer
  const open = (ws, rest) => {
    if (!ident) { rest(); return; }
    let wait = false;
    try { wait = waitReply() === true; } catch (e) {}
    say(ws);
    if (wait) held.set(ws, rest); else rest();
  };
  const reply = (ws, m) => {
    let again = false;
    try { again = onIdent(m) === true; } catch (e) {}
    if (again && ident) { say(ws); return; }
    const rest = held.get(ws);
    held.delete(ws);
    if (rest && !endsLine(m)) rest();
  };
  return { open, reply };
}
