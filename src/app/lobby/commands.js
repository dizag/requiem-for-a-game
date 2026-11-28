// src/app/lobby/commands.js — the lobby's controller (task 6): a table of
// commands, cmd[name](args). The view's clicks call them by the button's
// data-x; tests and the harness call them directly, without the DOM. Each
// does what the old click branch did: a pick closes the lobby, then hands
// onPick what the page enters.
//
// ctx: { store, shell, fetch, onPick, onRooms?, onClose } — onClose is the
// wiring's half of closing (stop the refresh timer, hide the view).

/**
 * @returns {{refresh:Function, close:Function, maze:Function, solo:Function,
 *   create:Function, join:Function, watch:Function, nick:Function}}
 */
function createCommands(ctx){
  const store = ctx.store, shell = ctx.shell;
  const isOpen = () => store.get().open;
  const leave = (pick) => { cmd.close(); ctx.onPick(pick); };
  // JOIN / WATCH: an owned maze is a conquest room, its entry says so
  // (mode); a plain room's pick is {kind, code} as before
  const enter = (kind) => ({ code, mode } = {}) => {
    if (code) leave(mode ? { kind, code, mode } : { kind, code });
  };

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
    maze(){ leave({ kind: "maze" }); },
    // MY ROOM: an open maze with corner towers for everyone (owner
    // 2026-11-28: the same rules as the other mazes — who takes the four
    // flags commands the ghosts); its code from the nick
    create(){
      const code = shell.createCode(store.get().rooms);
      cmd.close();
      store.apply("myRoom", code.split("@")[0]);
      ctx.onPick({ kind: "create", code, mode: "conquest", open: true });
    },
    join: enter("join"),
    watch: enter("watch"),
    nick({ value } = {}){ shell.setNick(value); },
  };
  return cmd;
}

export { createCommands };
