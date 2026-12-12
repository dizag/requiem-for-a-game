// src/app/lobby/commands.js — the lobby's controller (task 6): a table of
// commands, cmd[name](args). The view's clicks call them by the button's
// data-x; tests and the harness call them directly, without the DOM. A pick
// closes the lobby, then hands onPick what the page enters. Owner
// 2026-11-28: the only pick is ENTER (maze); refresh stays because the
// relay's list feeds onRooms (main.js: the alert bar).
//
// ctx: { store, shell, fetch, onPick, onRooms?, onClose } — onClose is the
// wiring's half of closing (stop the refresh timer, hide the view).

/**
 * @returns {{refresh:Function, close:Function, maze:Function, nick:Function}}
 */
function createCommands(ctx){
  const store = ctx.store, shell = ctx.shell;
  const isOpen = () => store.get().open;

  const cmd = {
    async refresh(){
      if (!isOpen()) return;
      const l = await shell.fetchRooms(ctx.fetch);
      if (!isOpen()) return;
      store.apply("rooms", l);
      if (l && ctx.onRooms) try { ctx.onRooms(l); } catch (e){}
    },
    close(){
      store.apply("open", false);
      ctx.onClose();
    },
    maze(){ if (store.get().loading) return; cmd.close(); ctx.onPick({ kind: "maze" }); },
    nick({ value } = {}){ shell.setNick(value); },
  };
  return cmd;
}

export { createCommands };
