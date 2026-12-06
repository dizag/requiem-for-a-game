// src/adapters/hud-dom/tempo.js — maze tempo Task 9: the tempo line in the
// maze, for everyone in it (owner, attacker, passer, watcher). It reads only
// the View's plugins.tempo ({pct, next: null | {pct, left}}, the tempo
// plugin's view data): a change that waits shows its countdown in seconds
// (rounded up), a maze off the normal speed shows its percent, a maze at
// the normal speed (and classic, with no tempo at all) shows nothing.
// Words come from the text port (t); text is written with textContent only.
import { t } from "../../lang/index.js";
import { TICK_MS } from "../../config/numbers.js";
import { TEMPO_PCT } from "../../config/tempo.js";

const MS = 1000;
const secs = (ticks) => Math.ceil(ticks * TICK_MS / MS);
// by "a change waits"
const WAITS = {
  true:  (d) => ({ key: "tempo.countdown", args: { pct: d.next.pct, n: secs(d.next.left) } }),
  false: (d) => NOW[d.pct !== TEMPO_PCT](d),
};
// by "the maze is off the normal speed"
const NOW = {
  true:  (d) => ({ key: "tempo.now", args: { pct: d.pct } }),
  false: () => null,
};

/**
 * The line's key and args, or null for no line.
 * @param {{pct:number, next:null|{pct:number, left:number}}|null|undefined} d
 * @returns {null|{key:string, args:Object}}
 */
function tempoLine(d){
  if (!d) return null;
  return WAITS[!!d.next](d);
}

const NO_HUD = { update(){} };

/**
 * @param {Element|null} el  the line's element (none: nothing is shown)
 * @returns {{update:function(Object)}}  update(view) once per frame
 */
function createTempoHud(el){
  if (!el) return NO_HUD;
  let last = null;
  return {
    update(view){
      const line = tempoLine(view && view.plugins && view.plugins.tempo);
      const s = line === null ? "" : t(line.key, line.args);
      if (s === last) return;
      last = s;
      el.textContent = s;
      el.hidden = line === null;
    },
  };
}

export { tempoLine, createTempoHud };
