// src/app/lobby.js — the page's one menu (B0 T14, from the old
// pac-rooms.js). Owner 2026-11-28: its one button is PLAY (your maze, the
// home square on the world map); it lists no rooms to join. A page without
// ?room= opens on it; the end of a round and a dead net come back to it.
// The relay's list still refreshes every 2 s while open (never cached):
// onRooms reads it (the alert bar).
// The nick maps a display name onto the tab's ID, in memory only.
//
// Task 6: the lobby is a page of commands over a state. This file only
// wires the three parts in src/app/lobby/: the model (state + rowsOf, what
// the rows read), the commands (cmd[name](args), the
// controller) and the view (the DOM, from index.html's templates). The
// returned object keeps the old API and adds cmd, so tests and the harness
// drive the lobby without clicking.
//
// containers-login Task 11: o.account (src/app/account/wire.js), when
// given, mounts the account panel inside the lobby's panel on every open.
import { createStore, rowsOf, panelOf } from "./lobby/model.js";
import { createCommands } from "./lobby/commands.js";
import { createView } from "./lobby/view.js";
import { statRows } from "./lobby/stats.js";
import { LOBBY_STATS } from "../config/lobby-stats.js";

function createLobby(o){
  const shell = o.shell;
  const store = createStore();
  let timer = 0;
  const cmd = createCommands({
    store, shell, fetch: o.fetch, onPick: o.onPick, onRooms: o.onRooms, line: o.line,
    onClose(){ clearInterval(timer); timer = 0; view.hide(); },
  });
  const view = createView(o.root, cmd);
  // any change while open repaints the list (only the list: the caret stays)
  store.subscribe((S) => { if (S.open) view.drawList(rowsOf(S)); });
  // owner 2027-01-02: the numbers under PLAY; o.stats = the feed (stats.js)
  const drawStats = () => view.drawStats(statRows(store.get().stats, LOBBY_STATS));
  async function askStats(){
    if (!o.stats) return;
    const s = await o.stats.ask();
    if (!store.get().open) return;
    store.apply("stats", s);
    drawStats();
  }
  const tick = () => { cmd.refresh(); askStats(); };

  function open(){
    if (store.get().open) return;
    store.apply("open", true);
    view.show();
    view.draw(panelOf(shell.myId(), shell.myNick()), rowsOf(store.get()));
    drawStats();
    // containers-login Task 11: the account panel at the end of the panel
    if (o.account) o.account.mount(o.root.querySelector(".panel"));
    clearInterval(timer);
    timer = setInterval(tick, 2000);
    tick();
  }

  return {
    open, close: cmd.close, refresh: cmd.refresh, cmd,
    isOpen: () => store.get().open,
    // the tab plays as another id now: an open panel shows it at once
    retitle(){ if (store.get().open) view.drawTitle(panelOf(shell.myId(), shell.myNick())); },
    // players-admin T5: the relay's nick for this id, in an open panel
    showNick(n){ if (store.get().open) view.showNick(n); },
    setRefused(key, args){ store.apply("refused", key, args); },
    setOwned(v){ store.apply("owned", v); },
    setLoading(v){ store.apply("loading", v); },
    dispose(){ cmd.close(); view.dispose(); },
  };
}

export { createLobby };
