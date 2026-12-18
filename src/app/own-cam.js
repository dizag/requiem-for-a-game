// src/app/own-cam.js — the camera turns with my hero's drawn turn (owner 2026-12-18: "the
// movement of the map stutters"). My hero is drawn turning from the press (own-turn.js), but
// the camera behind it was eased to the world's camTarget, which turns only when the code
// lands, D + 1 ticks later: on every turn the map first slid sideways after the boat for
// ~180 ms and then swung the other way (measured: the ground's screen flow reversed within
// three frames). Here the camera is asked for the turn as soon as the hero is drawn through
// it: the world's camTarget plus the turns pressed and not yet taken, by the world's own rule
// (core/cam-turn.js) — the very number the world's camTarget becomes when the code lands, so
// nothing steps then. Drawing only: it reads the hero and answers an angle; a turn the world
// never takes is forgotten by own-turn.js and the camera eases back with the hero.
import { camTurn } from "../core/cam-turn.js";

/** hero: the world's hero {h, camTarget, lastTurnDir}; heads: the headings it is drawn
    through before the world turns it (own-turn.js heads) -> the angle to ease the camera to */
export function ownCamTarget(hero, heads){
  let a = hero.camTarget, h = hero.h;
  for (const to of heads){ a += camTurn(h, to, hero.lastTurnDir); h = to; }
  return a;
}
