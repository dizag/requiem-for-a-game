// view.js — the View (B0 Task 13): one plain, frozen data snapshot of a maze
// world for whatever draws it (the 2D canvas today, an isometric Three.js
// city later). A renderer reads only this object, never the world, the net
// or page globals. It holds everything pac-render.js read from `world`,
// `NET` and `HERO`, in plain arrays and objects (no Set, Map, typed array or
// function), so it structured-clones and can cross a worker boundary.
// Positions are in cells (the core's milli-cells / SCALE). Colours are not
// here: a hero is drawn by its id, a ghost by its colour index `ci`, through
// the theme (src/adapters/assets-pixelnight).
// Pure: no DOM, no time source, no randomness; it never writes to w.
//
// Plugin entries: each plugin may declare a pure `viewData(w, extras, seat)`
// next to its `view` module (seat: the View's seat, my hero; artifacts T11;
// null when `me` has no hero, a watcher without a seat: follow-up
// 2026-11-22, so a plugin never shows it the first player's things);
// buildView calls it, in plugin order, and stores a
// non-null answer under view.plugins[plugin.id]. An answer may list
// `ownCells` (cell keys x*1000+y): energizer cells the plugin draws itself,
// left out of view.energ (the towers). The plugin list is extras.plugins,
// default STD_PLUGINS (the world does not expose the list it was built with).
import { STD_PLUGINS } from "../plugins/index.js";
import { seeGhost, PLACES } from "./visibility.js";
import { hunts } from "./hunts.js";
import { MS_PER_S } from "./units.js";
import { keyXY, winnerSeat, shieldOn } from "./machine/util.js";

/**
 * @typedef {Object} ViewHero
 * @property {number} id
 * @property {number} x          cells
 * @property {number} y          cells
 * @property {number} h          direction 0 N, 1 E, 2 S, 3 W
 * @property {number} want       queued direction
 * @property {boolean} moving
 * @property {boolean} alive
 * @property {boolean} done
 * @property {number} pow        power ms left (> 0 = powered)
 * @property {number} score
 * @property {number} camTarget  the camera angle this hero's turns ask for
 * @property {number} ci         colour index (= seat; the theme's seat palette)
 */

/**
 * @typedef {Object} ViewGhost
 * @property {number} x   cells
 * @property {number} y   cells
 * @property {number} h   direction
 * @property {number} ci  colour index (= ghost index; w.tpl key)
 * @property {boolean} eaten
 * @property {{maze:boolean, minimap:boolean}} see  this viewer is shown
 *           the ghost there (src/core/visibility.js, from its tags
 *           w.ghostTags(g) and whether the viewer is the maze's owner: my
 *           seat is w.ownerSeat or extras.commander is set); a renderer does
 *           not draw it where false
 * @property {boolean} hunts  it has found a ship and is after it
 *           (src/core/hunts.js); false in a stopped or won round, and for a
 *           ghost this viewer is not shown in the maze
 */

/**
 * @typedef {Object} View
 * @property {number} tick
 * @property {number} simMs
 * @property {string} state     "ready" | "play" | "cool" | "win" | "over"
 * @property {string} msg     a src/lang/en.js key, or "" (adapters call t(msg, msgArgs))
 * @property {Object|null} msgArgs  the {name} values for msg, or null
 * @property {string} mode      "classic" | "conquest" | "owned"
 * @property {number} cols
 * @property {number} rows
 * @property {number[]} maze    row-major, 1 = wall
 * @property {number[]} dots    cell keys x*1000+y
 * @property {number} dots0
 * @property {number[]} energ   cell keys, minus the plugins' ownCells
 * @property {number} nHeroes
 * @property {ViewHero[]} heroes
 * @property {ViewGhost[]} ghosts
 * @property {number} me        my seat (HERO); falls back to 0 if no hero
 * @property {number|null} watching  a tab without a hero: the hero it
 *           follows (= me); null for a tab with its own hero
 * @property {number} heading   my hero's direction (for a rotating camera)
 * @property {{attempt:number, secsLeft:number, conquered:boolean,
 *             ownerSeat:number}|null} conquest  null in classic
 * @property {{dead:boolean, watch:boolean, lobby:boolean}|null} net
 *           null = no net (solo)
 * @property {{angle:number}} camera
 * @property {string} deathText  "" = the renderer's default
 * @property {Object<string, Object>} plugins  plugin id -> its view data
 * @property {{towers:Array<{x:number, y:number, holder:number, ready:boolean}>,
 *             shield:number[]}|null} siege  null outside owned. towers[i]:
 *           holder = flags[i] (a seat, -1 = neutral), ready = the tower
 *           energizer is there (towerBack[i] === -1); shield[seat] = the
 *           tick the entry shield ends (shielded while tick < shield[seat])
 */

/**
 * @typedef {Object} ViewExtras
 * @property {{dead?:boolean, watch?:boolean, lobby?:boolean}} [net]
 *           the net status bits the old renderer read (NET.dead, NET.watch,
 *           NET.ls -> lobby); leave it out when there is no net
 * @property {{angle:number}} [camera]  the smoothed camera angle; default
 *           my hero's camTarget
 * @property {boolean} [panelOpen]      the owner's command panel is open
 * @property {boolean} [commander]      this tab is the owned maze's
 *           commander (its owner, watching after its hero fell): it sees
 *           the ghosts like the owner's seat does (a STEALTH one on the
 *           minimap too)
 * @property {string} [deathText]       the banner for a dead hero
 * @property {number} [follow]          a tab without a hero: the hero it
 *           watches (src/app/follow.js); the View's me and the plugins'
 *           seat are that hero
 * @property {Array<Object>} [plugins]  default STD_PLUGINS
 */

function deepFreeze(o){
  if (o && typeof o === "object" && !Object.isFrozen(o)){
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

// plain JSON-safe copy of a plugin's answer (it must not alias the world)
const plain = d => JSON.parse(JSON.stringify(d));

/**
 * @param {Object} w        a world from createWorld
 * @param {number} me       my seat
 * @param {ViewExtras} [extras]
 * @returns {View}
 */
function buildView(w, me, extras){
  const ex = extras || {};
  const S = w.SCALE;
  // a tab without a hero of its own follows ex.follow (src/app/follow.js:
  // a watcher picks the player it watches); without one, seat 0 for the
  // camera and no plugin seat (nobody's backpack)
  const follow = !w.heroes[me] && Number.isInteger(ex.follow) && w.heroes[ex.follow] ? ex.follow : null;
  const seat = w.heroes[me] ? me : (follow ?? 0);
  const mine = w.heroes[me] ? me : follow;   // the plugins' seat
  const hero = w.heroes[seat];
  const net = ex.net;
  // the owner sees all its ghosts everywhere: its own seat (the asked one,
  // not the seat-0 fallback) or its commander tab
  const owner = me === w.ownerSeat || !!ex.commander;

  const plugins = {}, own = new Set(), loaded = ex.plugins || STD_PLUGINS;
  for (const p of loaded){
    if (typeof p.viewData !== "function") continue;
    const d = p.viewData(w, ex, mine);
    if (d === null || d === undefined) continue;
    plugins[p.id] = plain(d);
    for (const k of (d.ownCells || [])) own.add(k);
  }

  const cq = w.cq;
  const tps = MS_PER_S / w.TICK_MS;
  const conquest = cq ? {
    attempt: cq.attempt,
    secsLeft: (w.state === "cool" && cq.coolUntil >= 0)
      ? Math.max(0, Math.ceil((cq.coolUntil - w.tick) / tps)) : 0,
    conquered: !!w.conquered,
    ownerSeat: winnerSeat(w),
  } : null;

  // siege (Task 20, spec §7.3): read only in owned, as sim.js does (a
  // conquest world carries the layer from creation, unused there)
  const sg = w.mode === "owned" && w.layerState && w.layerState.siege;
  const tl = w.layerState && w.layerState.towers;
  const siege = sg && tl ? {
    towers: tl.list.map((q, i) => ({ x: keyXY(q.key)[0], y: keyXY(q.key)[1],
                                     holder: sg.flags[i], ready: sg.towerBack[i] === -1 })),
    shield: sg.shield.slice(),
  } : null;

  // conquered stays true in a maze its winner then owns: there the guards serve on
  const won = w.conquered && w.mode !== "owned", running = w.state === "play" && !won;
  return deepFreeze({
    tick: w.tick, simMs: w.simMs, state: w.state, msg: w.msg,
    msgArgs: w.msgArgs ? { ...w.msgArgs } : null, mode: w.mode,
    cols: w.COLS, rows: w.ROWS,
    maze: Array.from(w.maze),
    dots: [...w.dots], dots0: w.dots0,
    energ: [...w.energ].filter(k => !own.has(k)),
    nHeroes: w.nHeroes,
    heroes: w.heroes.map(h => ({
      id: h.id, x: h.x / S, y: h.y / S, h: h.h, want: h.want, moving: h.moving,
      alive: h.alive, done: h.done, pow: h.pow, score: h.score, camTarget: h.camTarget,
      ci: h.id,
      // shield: nobody catches the hero now (the siege entry shield, the
      // safe time or the spawn shield; machine/util.js shieldOn): the page
      // draws it blinking and see-through
      shield: shieldOn(w, h),
    })),
    ghosts: w.ghosts.map(g => {
      const tags = w.ghostTags(g);
      const see = Object.fromEntries(PLACES.map(place => [place, seeGhost({ owner, place, tags })]));
      return { x: g.x / S, y: g.y / S, h: g.h, ci: g.ci, eaten: !!g.eaten, see,
               hunts: running && see.maze && hunts(w, g, loaded) };
    }),
    me: seat,
    watching: follow,
    heading: hero ? hero.h : 0,
    conquest,
    net: net ? { dead: !!net.dead, watch: !!net.watch, lobby: !!net.lobby } : null,
    camera: { angle: ex.camera ? ex.camera.angle : (hero ? hero.camTarget : 0) },
    deathText: ex.deathText || "",
    plugins,
    siege,
  });
}

export { buildView };
