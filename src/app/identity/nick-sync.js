// src/app/identity/nick-sync.js — players-admin T5: what the page does with
// the nick an "ok" ident / login reply carries. One job, a rule table:
// - a non-empty server nick replaces the local one;
// - an empty one never wipes it: the local nick (if any) goes to the relay
//   instead, ONCE per page life, and only on the lobby (presence) line that
//   is already open — a room socket's reply opens no extra socket; a later
//   lobby reply sends it then. So a nick from before the relay kept nicks
//   moves to the server.

const RULES = [
  { when: (srv) => srv !== "", act: (s) => s.take(s.srv) },
  { when: (srv, local, sent) => local !== "" && !sent, act: (s) => s.send(s.local) },
];

/**
 * @param {{local:() => string, take:(n:string) => void,
 *          line:() => ({nick:(n:string) => void}|null)}} o
 *        line: the open lobby line, or null (never opens one)
 * @returns {(serverNick:string|undefined) => void}
 */
export function createNickSync({ local, take, line }){
  let sent = false;
  const send = (n) => {
    const l = line();
    if (!l) return;
    l.nick(n);
    sent = true;
  };
  return (serverNick) => {
    const srv = typeof serverNick === "string" ? serverNick : "";
    const mine = String(local() || "");
    const rule = RULES.find((r) => r.when(srv, mine, sent));
    if (rule) rule.act({ srv, local: mine, take, send });
  };
}
