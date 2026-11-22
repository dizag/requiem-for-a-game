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
// The DOM-free rules (tables, picking, commands, tap / drag) are in
// command-panel-rules.js; this file keeps the panel itself and the exports.
import { t } from "../../lang/index.js";
import { MODS, ROUTE_MAX, CMD_RANGE_MIN, CMD_RANGE_MAX, DRAG_PX, SHOW, HINT, DRAG,
         TYPES, pickGhost, regionOf, tplCmd, cellAt, addPoint, selectGhost, tap,
         drag, isWall, applyIntents, modInView } from "./command-panel-rules.js";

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
