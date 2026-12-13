// src/app/command/command-target.js — remote-command Task 5: who feeds the
// COMMAND panel. Either the hero's own game (the main loop: mainUpdate,
// mainInput) or the side commander of one of my mazes picked on the world
// map (SideCommand: sideUpdate, side.input). The panel has one View source
// and one order sink at a time; the side wins while it is open.
//   panel: update / reset / openWhenOwned / onIntent / isOpen / ownsView (command-panel.js)
//   side: SideCommand (code / open / close / input.emit)
//   state: PageState (curCode, homeCode, isMine)
//   onView() (optional): viewing() changed (the world map redraws its frame)
//   auto (optional): owner 2026-12-06, the panel opens by itself (my maze
//   here, else the last picked / home maze as a side) until the player
//   closes it; a pick on the world map (or COMMAND off my maze) turns it on
//   again. A side that could not open or was lost stops it (no redial loop)
//   attackersOf(code) -> the attackers on my maze's square (AttackBook.count)
// owner 2026-12-13: every show goes through commandable.js (mine AND someone
// there); a pick of my empty maze waits in IdlePick (the world map's note)
// until someone comes in; recheck() on an attackers change
import { IntentInput } from "./intent-input.js";
import { commandable } from "./commandable.js";
import { IdlePick } from "./idle-pick.js";

const NOOP = () => {};

export class CommandTarget {
  #panel; #side; #state; #onView; #auto; #attackersOf;
  #idle = new IdlePick();
  #autoWanted = false;
  #picked = "";        // the side maze the panel shows ("" = the main loop)
  #lastPicked = "";
  #lastView = "";
  #lastCur;            // the maze my hero was in at the last main frame
  mainInput = new IntentInput();   // the main loop's face of the panel

  constructor({ panel, side, state, onView, attackersOf, auto = false }){
    this.#panel = panel; this.#side = side; this.#state = state; this.#auto = this.#autoWanted = auto;
    this.#attackersOf = attackersOf;
    this.#onView = onView || NOOP;
    panel.onIntent((it) => this.#order(it));
  }

  // the side maze shown, also while its socket still opens (side.code() is
  // "" until then: the main frames must not reach the panel meanwhile)
  #sideCode(){ return this.#picked || this.#side.code(); }

  // the one rule (commandable.js), on the page's state now
  #ok(code){
    const s = this.#state;
    return commandable(code, { isMine: (c) => s.isMine(c), curCode: s.curCode, attackersOf: this.#attackersOf });
  }

  #order(it){
    return (this.#sideCode() ? this.#side.input : this.mainInput).emit(it);
  }

  mainUpdate(v, info){
    const sc = this.#sideCode();
    // Review Focus 2: my hero walked into the maze the side watches; the
    // panel stays on it, now on the main loop's frames (fix round 1)
    if (sc && sc === this.#state.curCode){ this.#drop(); this.#panel.openWhenOwned(); }
    else this.#follow(sc);
    this.#settle();
    if (!this.#sideCode()) this.#panel.update(v, info);
    if (this.#auto && !this.#panel.isOpen()) this.#autoOpen();
    this.#changed();
  }

  // owner 2026-12-06 (the white frame stayed behind): my hero came into
  // another maze of mine — the panel (and the map's frame) follows it; a
  // pick made while I stay where I am is kept
  #follow(sc){
    const s = this.#state, hop = this.#lastCur !== undefined && s.curCode !== this.#lastCur;
    this.#lastCur = s.curCode;
    if (sc && hop && this.#ok(s.curCode)){ this.#drop(); this.#panel.openWhenOwned(); }
  }

  // the panel opens by itself: on my maze here, else on a maze of mine as a side
  #autoOpen(){
    if (this.#hereMine()) this.#panel.openWhenOwned();
    else this.want();
  }

  // my maze here: its room code is mine, or a local maze (?dev=visit: no
  // code) whose own View says I own it
  #hereMine(){
    const s = this.#state;
    return this.#ok(s.curCode) || (!s.curCode && this.#panel.ownsView());
  }

  sideUpdate(v, info){
    if (this.#sideCode()) this.#panel.update(v, info);
  }

  pick(code){
    const s = this.#state;
    if (!code || !s.isMine(code)) return;
    this.#lastPicked = code;
    this.#autoOn();
    if (!this.#ok(code)){ this.#idle.hold(code); this.#changed(); return; }
    this.#idle.clear();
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
    if (code && this.#ok(code)) this.pick(code);
  }

  // Task 6's ALERT: the maze attacked last
  jumpAlert(book){
    const code = book.last();
    if (code !== "") this.pick(code);
  }

  viewing(){
    const sc = this.#sideCode(), s = this.#state;
    if (sc) return sc;
    return this.#ok(s.curCode) && this.#panel.isOpen() ? s.curCode : "";
  }

  /** the world map's pick asks too (map-pick.js mapPickWatch) */
  canCommand(code){ return this.#ok(code); }

  /** the world map's note: a lang key while a picked maze of mine is empty, else null */
  note(){ return this.#idle.note(); }

  // the attackers changed (AttackBook onChange): the rule again
  recheck(){ this.#settle(); this.#changed(); }

  // someone came into the held (empty picked) maze: it opens (my hero
  // there: on the main loop's frames); no one left in the side maze: it
  // closes and is held again (the map's note)
  #settle(){
    const w = this.#idle.code(), sc = this.#sideCode(), here = this.#state.curCode;
    if (w && this.#ok(w)){ if (w === here){ this.#idle.clear(); this.#panel.openWhenOwned(); } else this.pick(w); }
    if (sc && sc !== here && !this.#ok(sc)){ this.#drop(); this.#idle.hold(sc); }
  }

  // the side loop ended (SideCommand onGone) or the relay said I lost it
  gone(code){
    if (!code || code !== this.#sideCode()) return;
    this.#auto = false;
    this.#drop();
    this.#changed();
  }

  // the player closed the panel: a side maze's socket goes with it
  closed(byUser){
    if (byUser) this.#auto = false;
    if (!this.#sideCode()) return;
    this.#drop();
    this.#changed();
  }

  // the main maze's orders are drawn while the panel shows it (hooks.panelOpen)
  mainOpen(){ return this.#panel.isOpen() && !this.#sideCode(); }

  // a pick or COMMAND by the player: the panel opens by itself again
  // (only where the page asked for it: auto is a constructor choice)
  #autoOn(){ if (this.#autoWanted) this.#auto = true; }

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
    const v = this.viewing() + "\n" + (this.note() || "");
    if (v === this.#lastView) return;
    this.#lastView = v;
    this.#onView();
  }
}
