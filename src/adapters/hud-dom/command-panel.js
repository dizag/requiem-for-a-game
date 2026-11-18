// src/adapters/hud-dom/command-panel.js — the owner's command panel (B0 T16).
// An Input adapter (src/ports/input.js): it turns clicks and drags into core
// commands and hands them to the loop as {k:"cmd", c} intents, the same
// command path every other input uses (net: sendCmd, solo/dev: the local
// queue). It reads only the frozen View (src/core/view.js) and the HudInfo
// the loop gives the HUD; never the world.
//
//  * The win screen of a conquest maze I won (my seat is the owner and I may
//    send commands): a COMMAND button that sends {k:"own"}. Once the maze is
//    owned the same button opens / closes the panel; the panel opens by
//    itself right after the own the button asked for.
//  * Siege Task 19: the same in commander mode (HudInfo.commander: a
//    watcher of a maze this tab owns; the loop sends its commands as XC).
//  * The panel (owned only): a click on a ghost picks it; four type buttons
//    (ghost types Task 5) pick what APPLY sends for it:
//      GUARD   a drag over the maze picks an area, passive / aggressive and
//              the range 1..8; {k:"tpl", ghost, kind:"ghost.patrol", region,
//              onDetect, range} (today's patrol, unchanged)
//      PATROL  each click on a cell (not on a ghost) adds a route point, at
//              most 6 (a 7th is ignored), CLEAR ROUTE empties it; passive /
//              aggressive and the range as GUARD; sent only with 2..6
//              points: {k:"tpl", ghost, kind:"ghost.route", route, onDetect,
//              range}
//      HUNT    no field: {k:"tpl", ghost, kind:"ghost.hunt"}
//      AMBUSH  a click on a cell (not on a ghost) sets / replaces the home:
//              {k:"tpl", ghost, kind:"ghost.ambush", home}
//    A modifier row (ghost modifiers Task 4): None / Stealth / Rush. APPLY
//    sends the tpl command, then {k:"mod", ghost, mod} unless it is None
//    (the core refuses a mod on a ghost with no template, and a tpl drops
//    the ghost's modifier, so the order is tpl, then mod).
//    CLEAR sends {k:"tplClear", ghost}. A command the core refuses changes
//    nothing (the core's own checks; the panel only counts route points).
//    While it is open the areas, routes and homes are drawn
//    (extras.panelOpen, see isOpen()).
// Picking another ghost empties the area, route and home and starts the
// modifier row from that ghost's modifier (the ghost-mods View entry, None
// without one; selectGhost), so APPLY keeps a STEALTH / RUSH ghost's; a
// click on a wall cell adds no route point and sets no home.
// The markup is in index.html (<template> cmdBtnTpl, cmdPanelTpl, cmdBoxTpl);
// this clones it, fills the texts and shows the parts SHOW gives the type.
// Screen <-> maze goes through opts.toWorld(clientX, clientY) -> [wx, wy]
// cells (the app asks the renderer). Text comes from the text port (t, built
// when the panel is made), textContent only.
import { t } from "../../lang/index.js";
import { DEFAULTS } from "../../config/numbers.js";

// the panel's types -> the template kinds the plugins register
const TYPES = ["guard", "patrol", "hunt", "ambush"];
const KINDS = { guard: "ghost.patrol", patrol: "ghost.route", hunt: "ghost.hunt",
                ambush: "ghost.ambush" };
// the panel's modifiers (data-mod) -> the {k:"mod"} command's mod, null = none
const MODS = { none: null, stealth: "stealth", rush: "rush" };
const MODS_VIEW = "ghost-mods";   // the plugin whose View entry holds the ghosts' modifiers
// the command limits (config.json "commands"; the plugins check the same numbers)
const { ROUTE_MIN, ROUTE_MAX, CMD_RANGE_MIN, CMD_RANGE_MAX } = DEFAULTS;
const PICK_R = 1.0;          // a click within one cell of a ghost picks it
const DRAG_PX = 6;           // a press that moves less is a click

/** the ghost nearest to (wx, wy) within PICK_R cells -> its ci, else -1 */
function pickGhost(view, wx, wy){
  let best = -1, bd = PICK_R * PICK_R;
  for (const g of view.ghosts){
    if (g.eaten) continue;
    const d = (g.x - wx) * (g.x - wx) + (g.y - wy) * (g.y - wy);
    if (d <= bd){ bd = d; best = g.ci; }
  }
  return best;
}

/** two maze points (cells) -> [x0, y0, x1, y1] whole cells inside the maze */
function regionOf(view, a, b){
  const cx = (x) => Math.max(0, Math.min(view.cols - 1, Math.round(x)));
  const cy = (y) => Math.max(0, Math.min(view.rows - 1, Math.round(y)));
  const x0 = cx(a[0]), x1 = cx(b[0]), y0 = cy(a[1]), y1 = cy(b[1]);
  return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
}

/** a maze point (cells) -> the whole cell [x, y] inside the maze */
function cellAt(view, w){
  return [Math.max(0, Math.min(view.cols - 1, Math.round(w[0]))),
          Math.max(0, Math.min(view.rows - 1, Math.round(w[1])))];
}

/** the route with one more point; at ROUTE_MAX points it stays as it is */
function addPoint(route, cell){
  const r = Array.isArray(route) ? route : [];
  return r.length >= ROUTE_MAX ? r : r.concat([[cell[0], cell[1]]]);
}

// the tpl command of each type from the panel's state s, null when it is
// not complete; d = {onDetect, range}, already clamped (field order = wire)
const TPL = {
  guard: (s, d) => (Array.isArray(s.region)
    ? { k: "tpl", ghost: s.ghost, kind: KINDS.guard, region: s.region.slice(),
        onDetect: d.onDetect, range: d.range } : null),
  patrol: (s, d) => {
    const r = s.route;
    if (!Array.isArray(r) || r.length < ROUTE_MIN || r.length > ROUTE_MAX) return null;
    return { k: "tpl", ghost: s.ghost, kind: KINDS.patrol, route: r.map(p => [p[0], p[1]]),
             onDetect: d.onDetect, range: d.range };
  },
  hunt: (s) => ({ k: "tpl", ghost: s.ghost, kind: KINDS.hunt }),
  ambush: (s) => (Array.isArray(s.home)
    ? { k: "tpl", ghost: s.ghost, kind: KINDS.ambush, home: [s.home[0], s.home[1]] } : null),
};

/** the panel's choice -> the tpl command, or null when it is not complete.
 *  s.type: one of TYPES, none = "guard" */
function tplCmd(s){
  if (!s || !(s.ghost >= 0)) return null;
  const type = s.type || "guard";
  if (!Object.hasOwn(TPL, type)) return null;
  const range = Math.max(CMD_RANGE_MIN, Math.min(CMD_RANGE_MAX, Math.round(+s.range) || CMD_RANGE_MIN));
  const onDetect = s.onDetect === "aggressive" ? "aggressive" : "passive";
  return TPL[type](s, { onDetect, range });
}

/** what APPLY sends for the panel's choice s: the tpl command, then the
 *  modifier's {k:"mod"} unless it is none, each as a {k:"cmd", c} intent;
 *  [] when the choice is not complete */
function applyIntents(s){
  const c = tplCmd(s);
  if (!c) return [];
  const mod = Object.hasOwn(MODS, s.mod) ? MODS[s.mod] : null;
  const cmds = mod ? [c, { k: "mod", ghost: c.ghost, mod }] : [c];
  return cmds.map(x => ({ k: "cmd", c: x }));
}

// what each type shows besides the common parts ([data-part] in the template)
const SHOW = {
  guard: ["area", "detect"],
  patrol: ["route", "detect"],
  hunt: [],
  ambush: ["home"],
};
// the hint under the type buttons, per type (text keys)
const HINT = { guard: "cmd.hint", patrol: "cmd.hintRoute", hunt: "cmd.hintHunt",
               ambush: "cmd.hintHome" };

/** true when the whole cell [x, y] is a wall of the View's maze */
function isWall(view, cell){
  return view.maze[cell[1] * view.cols + cell[0]] === 1;
}

// a click on an open cell (not on a ghost), per type; other types ignore it
const TAP = {
  patrol: (S, cell) => { S.route = addPoint(S.route, cell); },
  ambush: (S, cell) => { S.home = cell; },
};
// a drag from maze point a to b, per type; other types ignore it
const DRAG = {
  guard: (S, view, a, b) => { S.region = regionOf(view, a, b); },
};

/** ghost g's modifier as the row's value, from the ghost-mods plugin's
 *  View entry (there while the panel is open); "none" without one */
function modInView(view, g){
  const d = view && view.plugins && view.plugins[MODS_VIEW];
  const e = d && Array.isArray(d.ghosts) ? d.ghosts.find(x => x.ghost === g) : null;
  return e && Object.hasOwn(MODS, e.mod) ? e.mod : "none";
}

/** pick ghost g, whose modifier now is mod ("none" when left out); another
 *  ghost than the one picked starts from an empty area / route / home and
 *  its own modifier, so APPLY never sends one ghost's choice for another
 *  and a re-applied type keeps the ghost's modifier */
function selectGhost(S, g, mod){
  if (g !== S.ghost){
    S.region = null; S.route = []; S.home = null;
    S.mod = Object.hasOwn(MODS, mod) ? mod : "none";
  }
  S.ghost = g;
}

/** a click at maze point w (cells): picks a ghost within PICK_R, else the
 *  type's TAP on that cell — a wall cell adds nothing */
function tap(S, view, w){
  const g = pickGhost(view, w[0], w[1]);
  if (g >= 0){ selectGhost(S, g, modInView(view, g)); return; }
  const cell = cellAt(view, w);
  if (isWall(view, cell) || !Object.hasOwn(TAP, S.type)) return;
  TAP[S.type](S, cell);
}

/** a drag from maze point a to b: the type's DRAG, if it has one */
function drag(S, view, a, b){
  if (Object.hasOwn(DRAG, S.type)) DRAG[S.type](S, view, a, b);
}

/**
 * @param {Object} o
 * @param {HTMLElement} o.root     where the COMMAND button and the panel go
 * @param {HTMLElement} o.surface  the maze surface (the canvas)
 * @param {function(number, number): (number[]|null)} o.toWorld
 *        client px -> [wx, wy] cells for the View last drawn
 */
function createCommandPanel(o){
  const root = o.root, surface = o.surface, doc = root.ownerDocument;
  let cb = null, view = null, open = false, openOnOwn = false;
  const S = { type: "guard", ghost: -1, region: null, route: [], home: null,
              onDetect: "passive", range: 3, mod: "none" };

  // the markup is index.html's cmdBtnTpl / cmdPanelTpl / cmdBoxTpl; this
  // clones it and fills the texts ([data-t] = the text key)
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);
  const fill = (el) => {
    const all = [el, ...el.querySelectorAll("[data-t]")].filter(e => e.dataset.t);
    for (const e of all) e.textContent = t(e.dataset.t);
  };
  const btn = clone("cmdBtnTpl"), panel = clone("cmdPanelTpl");
  const box = clone("cmdBoxTpl");                    // the area being dragged
  fill(btn); fill(panel);
  const q = (sel) => panel.querySelector(sel);
  const lGhost = q(".cmdp-g"), hint = q(".cmdp-h");
  const lArea = q("span[data-part=area]"), lRoute = q("span[data-part=route]");
  const lHome = q("span[data-part=home]");
  const bTypes = [...panel.querySelectorAll("button[data-type]")];
  const bMods = [...panel.querySelectorAll("button[data-mod]")];
  const bPas = q("button[data-x=passive]"), bAgg = q("button[data-x=aggressive]");
  const iRange = q("input[name=range]");
  iRange.min = String(CMD_RANGE_MIN); iRange.max = String(CMD_RANGE_MAX);
  const parts = [...panel.querySelectorAll("[data-part]")];
  btn.hidden = true; panel.hidden = true; box.hidden = true;
  root.append(btn, panel);
  const stage = surface.parentNode || root;
  stage.appendChild(box);

  function emit(c){ if (cb) cb({ k: "cmd", c }); }
  function emitIntent(i){ if (cb) cb(i); }
  function paint(){
    const ty = S.type, show = SHOW[ty];
    lGhost.textContent = S.ghost >= 0 ? t("cmd.ghost", { n: S.ghost }) : t("cmd.ghostNone");
    lArea.textContent = S.region ? t("cmd.area", { a: S.region.join(",") }) : t("cmd.areaNone");
    lRoute.textContent = S.route.length
      ? t("cmd.route", { n: S.route.length, max: ROUTE_MAX }) : t("cmd.routeNone");
    lHome.textContent = S.home ? t("cmd.home", { a: S.home.join(",") }) : t("cmd.homeNone");
    hint.textContent = t(HINT[ty]);
    for (const b of bTypes) b.className = b.dataset.type === ty ? "on" : "";
    for (const b of bMods) b.className = b.dataset.mod === S.mod ? "on" : "";
    for (const e of parts) e.hidden = !show.includes(e.dataset.part);
    panel.dataset.type = ty;
    panel.dataset.mod = S.mod;
    panel.dataset.ghost = S.ghost >= 0 ? String(S.ghost) : "";
    panel.dataset.region = S.region ? S.region.join(",") : "";
    panel.dataset.route = S.route.map(p => p.join(",")).join(";");
    panel.dataset.home = S.home ? S.home.join(",") : "";
    bPas.className = S.onDetect === "passive" ? "on" : "";
    bAgg.className = S.onDetect === "aggressive" ? "on" : "";
    if (doc.activeElement !== iRange) iRange.value = String(S.range);
  }
  paint();

  // Task 19: the commander (watching my maze, its commands go as XC) is the
  // owner too — a watcher has no seat of its own (v.me is only a fallback)
  const isOwner = (v, info) => !!(v && v.conquest && info && info.cmd &&
                                  (info.commander || v.me === v.conquest.ownerSeat));
  const canOwn = (v, info) => isOwner(v, info) && v.mode === "conquest" &&
                              v.state === "win" && v.conquest.conquered;
  const owns = (v, info) => isOwner(v, info) && v.mode === "owned";
  let lastInfo = null;

  btn.addEventListener("click", () => {
    if (canOwn(view, lastInfo)){ openOnOwn = true; emit({ k: "own" }); return; }
    if (owns(view, lastInfo)){ open = !open; sync(); }
  });
  const setRange = () => {
    const n = Math.round(+iRange.value);
    if (n >= CMD_RANGE_MIN && n <= CMD_RANGE_MAX) S.range = n;
  };
  // the panel's buttons by data-x (a type button: data-type, a modifier
  // button: data-mod)
  const ACT = {
    clearRoute(){ S.route = []; },
    passive(){ S.onDetect = "passive"; },
    aggressive(){ S.onDetect = "aggressive"; },
    apply(){
      setRange();
      for (const i of applyIntents(S)) emitIntent(i);
    },
    clear(){ if (S.ghost >= 0) emit({ k: "tplClear", ghost: S.ghost }); },
  };
  // a button's data attribute -> what its value does; true = the panel changed
  const CLICK = {
    type: (v) => Object.hasOwn(SHOW, v) && ((S.type = v), true),
    mod: (v) => Object.hasOwn(MODS, v) && ((S.mod = v), true),
    x: (v) => Object.hasOwn(ACT, v) && (ACT[v](), true),
  };
  function onClick(e){
    const b = e.target && e.target.closest ? e.target.closest("button") : null;
    if (!b || !panel.contains(b)) return;
    const key = Object.keys(CLICK).find(k => b.dataset[k]);
    if (key && CLICK[key](b.dataset[key])) paint();
  }
  panel.addEventListener("click", onClick);
  iRange.addEventListener("input", setRange);
  iRange.addEventListener("change", () => { setRange(); paint(); });

  // the maze surface: a click picks a ghost (or, off a ghost, adds a route
  // point / sets the home); a drag picks an area (GUARD only)
  let down = null;
  function local(e){
    const r = stage.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }
  function onDown(e){
    if (!open || !view) return;
    const w = o.toWorld(e.clientX, e.clientY);
    if (!w) return;
    down = { x: e.clientX, y: e.clientY, w, l: local(e) };
    try { surface.setPointerCapture(e.pointerId); } catch (x) {}
  }
  function onMove(e){
    if (!down || !Object.hasOwn(DRAG, S.type)) return;
    if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) < DRAG_PX) return;
    const l = local(e);
    box.hidden = false;
    box.style.left = Math.min(l[0], down.l[0]) + "px";
    box.style.top = Math.min(l[1], down.l[1]) + "px";
    box.style.width = Math.abs(l[0] - down.l[0]) + "px";
    box.style.height = Math.abs(l[1] - down.l[1]) + "px";
  }
  function onUp(e){
    const d = down; down = null; box.hidden = true;
    if (!d || !view) return;
    const moved = Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) >= DRAG_PX;
    if (!moved) tap(S, view, d.w);
    else {
      const w = o.toWorld(e.clientX, e.clientY);
      if (w) drag(S, view, d.w, w);
    }
    paint();
  }
  surface.addEventListener("pointerdown", onDown);
  surface.addEventListener("pointermove", onMove);
  surface.addEventListener("pointerup", onUp);
  surface.addEventListener("pointercancel", () => { down = null; box.hidden = true; });

  function sync(){
    const own = canOwn(view, lastInfo), mine = owns(view, lastInfo);
    if (mine && openOnOwn){ open = true; openOnOwn = false; }
    if (!mine){ open = false; if (!own) openOnOwn = false; }
    btn.hidden = !(own || mine);
    btn.className = open ? "on" : "";
    panel.hidden = !open;
  }

  return {
    onIntent(f){ cb = f; },
    /** the HUD's call: one View per frame + HudInfo ({cmd} = I may command) */
    update(v, info){ view = v; lastInfo = info || null; sync(); },
    /** the patrol areas are drawn while this is true (extras.panelOpen) */
    isOpen: () => open,
    dispose(){
      cb = null;
      panel.removeEventListener("click", onClick);
      surface.removeEventListener("pointerdown", onDown);
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerup", onUp);
      btn.remove(); panel.remove(); box.remove();
    },
  };
}

export { createCommandPanel, pickGhost, regionOf, tplCmd, cellAt, addPoint, TYPES,
         selectGhost, tap, drag, isWall, applyIntents, modInView };
