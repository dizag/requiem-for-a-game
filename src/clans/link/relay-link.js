// relay-link.js — the clans page's real connection (design-clans.md,
// „Кланът в релето“): the game's /room socket, a side ident (the relay
// checks the ticket but never pushes the game's tab out), then clanHello.
// Same face as the fake link: hello(nick), send(msg). onState tells the
// page: connecting, ready, noTicket, closed.
const IDENT = {
  ok: (l) => { l.state("ready"); l.greet(); },
};

export function createRelayLink({ WebSocket, url, ticket, onMsg, onState }){
  let nick = null;
  let ready = false;
  let refused = false;     // noTicket stays the last word, not "closed"
  const ws = new WebSocket(url);
  const put = (m) => ws.send(JSON.stringify(m));
  const l = {
    state: (s) => { ready = s === "ready"; onState(s); },
    greet: () => { if (ready && nick) put({ t: "clanHello", nick }); },
  };
  onState("connecting");
  ws.onopen = () => put({ t: "ident", id: ticket.id, key: ticket.key, tab: ticket.tab, side: true });
  ws.onmessage = (e) => {
    let m; try { m = JSON.parse(e.data); } catch (err) { return; }
    if (m.t !== "ident") { onMsg(m); return; }
    (IDENT[m.k] || (() => { refused = true; l.state("noTicket"); ws.close(); }))(l);
  };
  ws.onclose = () => { if (!refused) l.state("closed"); };
  return {
    hello: (n) => { nick = n; l.greet(); },
    send: (m) => { if (ready) put(m); },
  };
}
