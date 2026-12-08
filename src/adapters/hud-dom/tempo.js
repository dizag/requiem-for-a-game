// src/adapters/hud-dom/tempo.js — maze tempo Task 9: the tempo line in the
// maze, for everyone in it (owner, attacker, passer, watcher). It reads only
// the View's plugins.tempo ({pct, next: null | {pct, left}}, the tempo
// plugin's view data): a change that waits shows its countdown in seconds
// (rounded up), a maze off its normal speed shows its percent, a maze at
// its normal speed (owner 2026-12-08: the map's base, e.g. 160) (and classic, with no tempo at all) shows nothing.
// Words come from the text port (t); text is written with textContent only.
import { t } from "../../lang/index.js";
import { TICK_MS } from "../../config/numbers.js";
import { TEMPO_PCT } from "../../config/tempo.js";
import { createHudLog } from "./hud-log.js";

const MS = 1000;
const secs = (ticks) => Math.ceil(ticks * TICK_MS / MS);
// by "a change waits"
const WAITS = {
  true:  (d) => ({ key: "tempo.countdown", args: { pct: d.next.pct, n: secs(d.next.left) } }),
  false: (d, normal) => NOW[d.pct !== normal](d),
};
// by "the maze is off the normal speed"
const NOW = {
  true:  (d) => ({ key: "tempo.now", args: { pct: d.pct } }),
  false: () => null,
};

/**
 * The line's key and args, or null for no line.
 * @param {{pct:number, next:null|{pct:number, left:number}}|null|undefined} d
 * @param {number|null} [normal]  the maze's own normal speed (unknown: 100)
 * @returns {null|{key:string, args:Object}}
 */
function tempoLine(d, normal){
  if (!d) return null;
  return WAITS[!!d.next](d, Number.isInteger(normal) ? normal : TEMPO_PCT);
}

const NO_HUD = { update(){} };

/**
 * @param {Element|null} el  the line's element (none: nothing is shown)
 * @param {function():(number|null)} [normalOf]  the maze's normal speed now
 * @returns {{update:function(Object)}}  update(view) once per frame
 */
function createTempoHud(el, normalOf = () => null){
  if (!el) return NO_HUD;
  let last = null;
  return {
    update(view){
      const line = tempoLine(view && view.plugins && view.plugins.tempo, normalOf());
      const s = line === null ? "" : t(line.key, line.args);
      if (s === last) return;
      last = s;
      el.textContent = s;
      el.hidden = line === null;
    },
  };
}

/**
 * owner 2026-12-08: the tempo line goes to the event log, not over the maze
 * (hud-log.js): a new line when it changes, not each second of a countdown.
 * @param {function(string, Object)} say  the event log's line
 * @param {function():(number|null)} [normalOf]
 */
function createTempoLog(say, normalOf = () => null){
  const log = createHudLog(say);
  return {
    update(view){
      const line = tempoLine(view && view.plugins && view.plugins.tempo, normalOf());
      log.put("tempo", line === null ? "" : t(line.key, line.args));
    },
  };
}

export { tempoLine, createTempoHud, createTempoLog };
