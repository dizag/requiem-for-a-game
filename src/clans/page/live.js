// live.js — the clans page's live mode (design-clans.md, „Кланът в
// релето“): one real player — the one this browser plays the game as —
// talks to the relay's clans over the game's /room socket. The relay keeps
// the clans, the wallet and the delivered count; the page only shows them.
// The name typed here is kept in this browser (CFG.live.nickKey).
import CFG from "../../config/clans.json" with { type: "json" };
import { createRelayLink } from "../link/relay-link.js";
import { newPlayer, receive, screen } from "./model.js";
import { createCommands } from "./commands.js";
import { createView } from "./view.js";

const NO_ROSTER = [];

export function startLive(doc, ticket, storage){
  const win = doc.defaultView;
  const url = (win.location.protocol === "https:" ? "wss://" : "ws://") + win.location.host + CFG.live.path;
  const model = newPlayer();
  let me = null;           // my pseudonym (clanYou), never the ticket's id
  let view = null;
  const draw = () => view.render(screen(model, me || "", CFG, model.points, NO_ROSTER), me || "", NO_ROSTER);

  // relay -> page: clanYou names me, the rest folds into the model
  const onMsg = (m) => {
    if (m.t === "clanYou"){ me = m.id; view.linkState("in"); return; }
    receive(model, m, CFG);
    draw();
  };
  let link = null;
  const page = {
    enter: () => {
      const nick = String(view.read("nick")).trim();
      if (!nick) return;
      try { storage.setItem(CFG.live.nickKey, nick); } catch (e){}
      link.hello(nick);
    },
  };
  const cmd = createCommands({ send: (m) => link.send(m), read: (n) => view.read(n), clear: (n) => view.clear(n), page });
  view = createView(doc, cmd.run);
  view.mode("live");
  draw();
  link = createRelayLink({ WebSocket: win.WebSocket, url, ticket, onMsg, onState: (s) => view.linkState(s) });
  let saved = "";
  try { saved = storage.getItem(CFG.live.nickKey) || ""; } catch (e){}
  view.fill("nick", saved);
  if (saved) link.hello(saved);
}
