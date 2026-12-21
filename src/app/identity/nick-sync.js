// src/app/identity/nick-sync.js — players-admin T5 pre-review: what the page
// does with the nick an "ok" ident / login reply carries. One job, a rule
// table: a non-empty server nick replaces the local one; an empty one never
// wipes it — the local nick (if any) goes to the relay once instead, so a
// player's nick from before the relay kept nicks moves to the server.

const RULES = [
  { when: (srv) => srv !== "", act: (srv, o) => o.take(srv) },
  { when: (srv, local) => local !== "", act: (srv, o, local) => o.send(local) },
];

/**
 * @param {string|undefined} serverNick  the reply's nick ("" or none: the relay has none)
 * @param {{local:() => string, take:(n:string) => void, send:(n:string) => void}} o
 */
export function syncNick(serverNick, o){
  const srv = typeof serverNick === "string" ? serverNick : "";
  const local = String(o.local() || "");
  const rule = RULES.find((r) => r.when(srv, local));
  if (rule) rule.act(srv, o, local);
}
