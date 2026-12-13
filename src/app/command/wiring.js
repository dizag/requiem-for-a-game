// src/app/command/wiring.js — remote-command Task 5: the remote command's
// parts built together, so main.js only hands them out. The AttackBook (my
// attacked mazes: the signals and the map message write it, the world map
// reads it), the SideCommand (a second socket watching a picked maze as
// commander, through the page's RelayDialer with no pushes routed) and the
// CommandTarget (which loop feeds the COMMAND panel).
//   deps: panel (command-panel.js); state (PageState); shell (cid, layoutOf);
//   fetch; relay + createRelayNet (RelayDialer's); core, createLoop,
//   worldMaker, registry, replay (the side loop, sideLoopMaker);
//   onView() (optional): the viewed maze changed (the world map redraws);
//   book (optional): an AttackBook built earlier, else one is made here.
//   auto (default true): the panel opens by itself (CommandTarget).
import { AttackBook } from "./attack-book.js";
import { SideCommand, sideLoopMaker } from "./side-command.js";
import { CommandTarget } from "./command-target.js";
import { RelayDialer } from "../session/relay-dialer.js";

const NOOP = () => {};

export class CommandWiring {
  constructor({ panel, state, shell, fetch, relay, createRelayNet,
                core, createLoop, worldMaker, registry, replay, onView, book, auto = true }){
    // the page may build the book first (the panel's hasAlert reads it while
    // the panel is built, before this wiring exists)
    this.book = book || new AttackBook();
    // the side socket's signals, transits and map pushes: the main and the
    // lobby sockets carry the same, so none is routed from here
    const dialer = new RelayDialer({ relay, createRelayNet, onSignal: NOOP, onTransit: NOOP, onMap: NOOP });
    let target = null;
    const side = new SideCommand({
      dial: (code) => dialer.dial({ id: shell.cid, warm: null, isLive: () => side.code() === code }),
      layoutOf: (code) => shell.layoutOf(fetch, code),
      makeLoop: sideLoopMaker({ core, createLoop, worldMaker, registry, replay }),
      onFrame: (v, info) => target.sideUpdate(v, info),
      onGone: (code) => target.gone(code),
    });
    this.side = side;
    this.target = target = new CommandTarget({ panel, side, state, onView, auto,
                                               attackersOf: (code) => this.book.count(code) });
    // an invader came in or the last one left: the rule again (commandable.js)
    this.book.onChange(() => target.recheck());
  }

  // the world map's frames: red = attacked, the second = the panel's maze
  // note: the world map's line for my empty picked maze (a lang key or null)
  marks(){ return { attacked: this.book.codes(), viewing: this.target.viewing(), note: this.target.note() }; }
}
