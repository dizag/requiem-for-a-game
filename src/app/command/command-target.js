// src/app/command/command-target.js — remote-command Task 5: who feeds the
// COMMAND panel. Either the hero's own game (the main loop: mainUpdate,
// mainInput) or the side commander of one of my mazes picked on the world
// map (SideCommand: sideUpdate, side.input). The panel has one View source
// and one order sink at a time; the side wins while it is open.
//   panel: update / reset / openWhenOwned / onIntent / isOpen (command-panel.js)
//   side: SideCommand (code / open / close / input.emit)
//   state: PageState (curCode, homeCode, isMine)
//   onView() (optional): viewing() changed (the world map redraws its frame)
const NOOP = () => {};

/** The main loop's face of the panel: the loop hands it its intent handler. */
class MainInput {
  handler = null;
  onIntent(f){ this.handler = typeof f === "function" ? f : null; }
  dispose(){ this.handler = null; }
}

export class CommandTarget {
  #panel; #side; #state; #onView;
  #picked = "";        // the side maze the panel shows ("" = the main loop)
  #lastPicked = "";
  #lastView = "";
  mainInput = new MainInput();

  constructor({ panel, side, state, onView }){
    this.#panel = panel; this.#side = side; this.#state = state;
    this.#onView = onView || NOOP;
    panel.onIntent((it) => this.#order(it));
  }

  // the side maze shown, also while its socket still opens (side.code() is
  // "" until then: the main frames must not reach the panel meanwhile)
  #sideCode(){ return this.#picked || this.#side.code(); }

  #order(it){
    if (this.#sideCode()) return this.#side.input.emit(it);
    const h = this.mainInput.handler;
    return h ? h(it) : undefined;
  }

  mainUpdate(v, info){
    const sc = this.#sideCode();
    // Review Focus 2: my hero walked into the maze the side watches
    if (sc && sc === this.#state.curCode) this.#drop();
    if (!this.#sideCode()) this.#panel.update(v, info);
    this.#changed();
  }

  sideUpdate(v, info){
    if (this.#sideCode()) this.#panel.update(v, info);
  }

  pick(code){
    const s = this.#state;
    if (!code || !s.isMine(code)) return;
    this.#lastPicked = code;
    if (code === this.#sideCode()){ this.#panel.openWhenOwned(); return; }
    if (code === s.curCode) this.#drop();
    else this.#show(code);
    this.#panel.openWhenOwned();
    this.#changed();
  }

  // the panel's own button on a view I may not command
  want(){
    const s = this.#state;
    const code = [this.#lastPicked, s.homeCode].find((c) => c && s.isMine(c));
    if (code) this.pick(code);
  }

  // Task 6's ALERT: the maze attacked last
  jumpAlert(book){
    const code = book.last();
    if (code !== "") this.pick(code);
  }

  viewing(){
    const sc = this.#sideCode(), s = this.#state;
    if (sc) return sc;
    return s.isMine(s.curCode) && this.#panel.isOpen() ? s.curCode : "";
  }

  // the side loop ended (SideCommand onGone) or the relay said I lost it
  gone(code){
    if (!code || code !== this.#sideCode()) return;
    this.#drop();
    this.#changed();
  }

  // the player closed the panel: a side maze's socket goes with it
  closed(){
    if (!this.#sideCode()) return;
    this.#drop();
    this.#changed();
  }

  // the main maze's orders are drawn while the panel shows it (hooks.panelOpen)
  mainOpen(){ return this.#panel.isOpen() && !this.#sideCode(); }

  #show(code){
    this.#panel.reset();
    this.#picked = code;
    Promise.resolve(this.#side.open(code)).catch(() => this.gone(code));
  }

  // back to the main loop: the side closes, the panel forgets its maze
  #drop(){
    this.#picked = "";
    this.#side.close();
    this.#panel.reset();
  }

  #changed(){
    const v = this.viewing();
    if (v === this.#lastView) return;
    this.#lastView = v;
    this.#onView();
  }
}
