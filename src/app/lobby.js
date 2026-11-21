// src/app/lobby.js — the rooms list, the one menu there is (B0 T14), from
// the old pac-rooms.js. A page without ?room= opens on it; the end of a
// round and a dead net come back to it. The list refreshes every 2 s while
// open (never cached). The nick maps a display name onto the tab's ID, in
// memory only.
//
// Task 6: the lobby is a page of commands over a state. This file only
// wires the three parts in src/app/lobby/: the model (state + rowsOf, what
// each row reads and offers), the commands (cmd[name](args), the
// controller) and the view (the DOM, from index.html's templates). The
// returned object keeps the old API and adds cmd, so tests and the harness
// drive the lobby without clicking.
//
// containers-login Task 11: o.account (src/app/account/wire.js), when
// given, mounts the account panel inside the lobby's panel on every open.
import { rowActions, ownedRow, createStore, rowsOf, panelOf } from "./lobby/model.js";
import { createCommands } from "./lobby/commands.js";
import { createView } from "./lobby/view.js";

function createLobby(o){
  const shell = o.shell;
  const store = createStore();
  let timer = 0;
  const cmd = createCommands({
    store, shell, fetch: o.fetch, onPick: o.onPick, onRooms: o.onRooms,
    onClose(){ clearInterval(timer); timer = 0; view.hide(); },
  });
  const view = createView(o.root, cmd);
  // any change while open repaints the list (only the list: the caret stays)
  store.subscribe((S) => { if (S.open) view.drawList(rowsOf(S)); });

  function open(){
    if (store.get().open) return;
    store.apply("open", true);
    view.show();
    view.draw(panelOf(shell.myId(), shell.myNick()), rowsOf(store.get()));
    // containers-login Task 11: the account panel at the end of the panel
    if (o.account) o.account.mount(o.root.querySelector(".panel"));
    clearInterval(timer);
    timer = setInterval(cmd.refresh, 2000);
    cmd.refresh();
  }

  return {
    open, close: cmd.close, refresh: cmd.refresh, cmd,
    isOpen: () => store.get().open,
    // the tab plays as another id now: an open panel shows it at once
    retitle(){ if (store.get().open) view.drawTitle(panelOf(shell.myId(), shell.myNick())); },
    setRefused(key, args){ store.apply("refused", key, args); },
    setOwned(v){ store.apply("owned", v); },
    // Task 19: the codes this tab owns and its MY MAZE code
    setMine(set, home){ store.apply("mine", set, home); },
    dispose(){ cmd.close(); view.dispose(); },
  };
}

export { createLobby, rowActions, ownedRow };
