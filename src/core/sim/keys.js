// src/core/sim/keys.js — the interaction keys of a touch (mode, rel,
// shield, aState, bState, tpl), each from the machine's derived states
// (keyOf: exactly one state of a dim holds), and the collide fires
// (heroTouch, ghostTouch). Owns powAtTick (the power at the tick's start).
"use strict";
import { siegeOf, shieldOn } from "../machine/util.js";

// c: {w, MACH, TPL} -> {heroKeys, ghostKeys, heroTouch, ghostTouch,
// setPowAtTick}; sets w.powHeld
function installKeys(c){
  const { w, MACH, TPL } = c;
  // power state for hero x hero: live pow; in owned a power that ran out
  // during this tick counts until the tick ends (powAtTick: pow > 0 at the
  // tick's start, by seat), so two powers ending in the same tick only block
  // (spec §2.2). powAtTick is derived from the serialized pow at the start
  // of every tick (tick()), before any substep reads it.
  let powAtTick = [];
  w.powHeld = (id) => powAtTick[id] === true;
  // The interaction keys come from derived states, never computed here
  // (final review): each dim is a table state -> key, and exactly one of
  // its states holds for the subject (keyOf throws otherwise; no
  // first-match, no list order).
  //   power  charged (pow > 0) | graced (owned, pow ran out this tick) |
  //          drained (neither) -> powered | powered | plain;
  //   side   a hero's side: sideNone (classic has no sides) | sideOwn
  //          (the owner's seat) | sideForeign -> none | own | foreign, the
  //          rel to a ghost; hero x hero: b relative to a is the pair of
  //          their sides (PAIR_KEY: the same side "own", else "foreign");
  //   ghost  eyes | frightened | calm -> eyes | fright | normal;
  //   hero   dead | powered | plain (aState to a ghost; powered: the old
  //          guard heroPowered).
  const POW_KEY   = { charged: "powered", graced: "powered", drained: "plain" };
  const SIDE_KEY  = { sideNone: "none", sideOwn: "own", sideForeign: "foreign" };
  const PAIR_KEY  = { "none/none": "none", "own/own": "own", "foreign/foreign": "own",
                      "own/foreign": "foreign", "foreign/own": "foreign" };
  const GHOST_KEY = { eyes: "eyes", frightened: "fright", calm: "normal" };
  const HERO_KEY  = { dead: "dead", powered: "powered", plain: "plain" };
  const notOne = (dim, on) => { throw new Error("key " + dim + ": " + on.length + " states hold (" + on.join(", ") + ")"); };
  const ONE = { 1: (table, on) => table[on[0]] };
  function keyOf(dim, table, subj){
    const on = MACH.states(w, subj, Object.keys(table));
    return (ONE[on.length] ?? (() => notOne(dim, on)))(table, on);
  }
  const heroPowState = (h) => keyOf("power", POW_KEY, h);
  const sideOf = (h) => keyOf("side", SIDE_KEY, h);
  // hero x ghost: the owner is "own" only while the ghosts obey it (a flag
  // lost, owner 2026-12-06: they eat it like any intruder)
  const GHOST_SIDE_KEY = { sideNone: "none", ghostFriendSide: "own", ghostFoeSide: "foreign" };
  const ghostSideOf = (h) => keyOf("ghostSide", GHOST_SIDE_KEY, h);
  const heroRel = (a, b) => PAIR_KEY[sideOf(a) + "/" + sideOf(b)];
  // Siege Task 16 (spec §7.1): the key shield: "on" while the seat's entry
  // shield lasts (w.tick < shield[seat], an end tick in the siege layer),
  // else "off"; undefined outside owned or without the siege layer. The
  // core only fills the key: the plugin's rows decide what a shield does.
  // hero x hero: the pair "<a>/<b>" (e.g. "on/off"), undefined likewise.
  // Economy Task 4: the key also fills for a hero in its safe window after
  // a rescue, and (owner 2026-11-29) in its spawn shield (shieldOn, any
  // mode); a pair fills when either side's does.
  const SHIELD_STATE = { shielded: "on", unshielded: "off" };
  const shieldKeyed = (h) => siegeOf(w) !== null || shieldOn(w, h);
  const shieldState = (h) => keyOf("shield", SHIELD_STATE, h);
  const SHIELD_KEY = {
    false: () => undefined,
    true:  shieldState,
  };
  const SHIELD_PAIR = {
    false: () => undefined,
    true:  (a, b) => shieldState(a) + "/" + shieldState(b),
  };
  const shieldOf = (h) => SHIELD_KEY[shieldKeyed(h)](h);
  const shieldPair = (a, b) => SHIELD_PAIR[shieldKeyed(a) || shieldKeyed(b)](a, b);
  // collide hero hero (state machine Task 6): aState/bState the power state
  // of each (states charged/graced/drained: owned's same-tick rule), rel b
  // relative to a (the pair of their side states)
  function heroKeys(a, b){
    return { mode: w.mode, rel: heroRel(a, b), shield: shieldPair(a, b),
             aState: heroPowState(a), bState: heroPowState(b), subj: { a, b } };
  }
  function heroTouch(a, b, out){
    w.fire("collide", "hero", "hero", { ...heroKeys(a, b), out });
  }
  // hero x ghost (event "collide", b "ghost"): the keys, shared by
  // killCheck and the wall probe below, each from its states (keyOf).
  function ghostKeys(h, g){
    return { mode: w.mode, rel: ghostSideOf(h), shield: shieldOf(h),
             aState: keyOf("hero", HERO_KEY, h), bState: keyOf("ghost", GHOST_KEY, g),
             tpl: gTplOf(g), subj: { a: h, b: g } };
  }
  function ghostTouch(h, g, out){
    return w.fire("collide", "hero", "ghost", { ...ghostKeys(h, g), out });
  }
  const setPowAtTick = (a) => { powAtTick = a; };

  // B0 T10: dim gTpl на допира — стойността на шаблона на духа (template
  // gTpl(), напр. "patrol-aggressive"); "none" без шаблон, извън owned и за
  // „очи" (изяден дух не убива). Fright не я сменя (виж слоя ghostBehavior).
  // (the state orderable = owned and not eaten; a ghost without a template,
  // or a template without gTpl, reads "none")
  const TPL_NONE = () => "none";
  const tplKey = (p) => ((p && TPL.get(p.kind)?.gTpl) || TPL_NONE)(p);
  const GTPL = { true: (g) => tplKey(w.tpl[g.ci]), false: TPL_NONE };
  function gTplOf(g){
    return GTPL[MACH.states(w, g, ["orderable"]).length === 1](g);
  }
  return { heroKeys, ghostKeys, heroTouch, ghostTouch, setPowAtTick };
}

export { installKeys };
