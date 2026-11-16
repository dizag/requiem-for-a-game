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
//    CLEAR sends {k:"tplClear", ghost}. A command the core refuses changes
//    nothing (the core's own checks; the panel only counts route points).
//    While it is open the areas, routes and homes are drawn
//    (extras.panelOpen, see isOpen()).
// Screen <-> maze goes through opts.toWorld(clientX, clientY) -> [wx, wy]
// cells (the app asks the renderer). Text comes from the text port (t, built
// when the panel is made), textContent only.
import { t } from "../../lang/index.js";

// the panel's types -> the template kinds the plugins register
const TYPES = ["guard", "patrol", "hunt", "ambush"];
const KINDS = { guard: "ghost.patrol", patrol: "ghost.route", hunt: "ghost.hunt",
                ambush: "ghost.ambush" };
const ROUTE_MIN = 2, ROUTE_MAX = 6;   // ghost-route's command limits (not game numbers)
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

/** the panel's choice -> the tpl command, or null when it is not complete.
 *  s.type: one of TYPES, none = "guard" */
function tplCmd(s){
  if (!s || !(s.ghost >= 0)) return null;
  const type = s.type || "guard", kind = KINDS[type];
  const range = Math.max(1, Math.min(8, Math.round(+s.range) || 1));
  const onDetect = s.onDetect === "aggressive" ? "aggressive" : "passive";
  if (type === "guard"){
    if (!Array.isArray(s.region)) return null;
    return { k: "tpl", ghost: s.ghost, kind, region: s.region.slice(), onDetect, range };
  }
  if (type === "patrol"){
    const r = s.route;
    if (!Array.isArray(r) || r.length < ROUTE_MIN || r.length > ROUTE_MAX) return null;
    return { k: "tpl", ghost: s.ghost, kind, route: r.map(p => [p[0], p[1]]), onDetect, range };
  }
  if (type === "hunt") return { k: "tpl", ghost: s.ghost, kind };
  if (type === "ambush"){
    if (!Array.isArray(s.home)) return null;
    return { k: "tpl", ghost: s.ghost, kind, home: [s.home[0], s.home[1]] };
  }
  return null;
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
              onDetect: "passive", range: 3 };

  const el = (tag, attrs, text) => {
    const e = doc.createElement(tag);
    for (const k in attrs || {}) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  };
  const btn = el("button", { id: "cmdBtn", type: "button" }, t("cmd.button"));
  const panel = el("div", { id: "cmdPanel", class: "cmdp" });
  const lGhost = el("span", { class: "cmdp-g" }), lArea = el("span", { class: "cmdp-a" });
  const lRoute = el("span", { class: "cmdp-a" }), lHome = el("span", { class: "cmdp-a" });
  const TYPE_TEXT = { guard: t("cmd.type.guard"), patrol: t("cmd.type.patrol"),
                     hunt: t("cmd.type.hunt"), ambush: t("cmd.type.ambush") };
  const bTypes = TYPES.map(k => el("button", { type: "button", "data-type": k }, TYPE_TEXT[k]));
  const bRoute = el("button", { type: "button", "data-x": "clearRoute", class: "alt" }, t("cmd.clearRoute"));
  const bPas = el("button", { type: "button", "data-x": "passive" }, t("cmd.passive"));
  const bAgg = el("button", { type: "button", "data-x": "aggressive" }, t("cmd.aggressive"));
  const lRange = el("label", {}, t("cmd.range"));
  const iRange = el("input", { type: "number", name: "range", min: "1", max: "8", step: "1" });
  lRange.appendChild(iRange);
  const bApply = el("button", { type: "button", "data-x": "apply" }, t("cmd.apply"));
  const bClear = el("button", { type: "button", "data-x": "clear", class: "alt" }, t("cmd.clear"));
  const hint = el("div", { class: "cmdp-h" }, t("cmd.hint"));
  const row0 = el("div", { class: "cmdp-r" });
  const row1 = el("div", { class: "cmdp-r" }), row2 = el("div", { class: "cmdp-r" });
  row0.append(...bTypes);
  row1.append(lGhost, lArea, lRoute, lHome);
  row2.append(bPas, bAgg, lRange, bRoute, bApply, bClear);
  panel.append(row0, hint, row1, row2);
  const box = el("div", { class: "cmdp-box" });     // the area being dragged
  btn.hidden = true; panel.hidden = true; box.hidden = true;
  root.append(btn, panel);
  const stage = surface.parentNode || root;
  stage.appendChild(box);

  function emit(c){ if (cb) cb({ k: "cmd", c }); }
  const HINT = { guard: "cmd.hint", patrol: "cmd.hintRoute", hunt: "cmd.hintHunt",
                 ambush: "cmd.hintHome" };
  function paint(){
    const ty = S.type, detect = ty === "guard" || ty === "patrol";
    lGhost.textContent = S.ghost >= 0 ? t("cmd.ghost", { n: S.ghost }) : t("cmd.ghostNone");
    lArea.textContent = S.region ? t("cmd.area", { a: S.region.join(",") }) : t("cmd.areaNone");
    lRoute.textContent = S.route.length
      ? t("cmd.route", { n: S.route.length, max: ROUTE_MAX }) : t("cmd.routeNone");
    lHome.textContent = S.home ? t("cmd.home", { a: S.home.join(",") }) : t("cmd.homeNone");
    hint.textContent = t(HINT[ty]);
    for (const b of bTypes) b.className = b.dataset.type === ty ? "on" : "";
    lArea.hidden = ty !== "guard";
    lRoute.hidden = bRoute.hidden = ty !== "patrol";
    lHome.hidden = ty !== "ambush";
    bPas.hidden = bAgg.hidden = lRange.hidden = !detect;
    panel.dataset.type = ty;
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
  for (const b of bTypes) b.addEventListener("click", () => { S.type = b.dataset.type; paint(); });
  bRoute.addEventListener("click", () => { S.route = []; paint(); });
  bPas.addEventListener("click", () => { S.onDetect = "passive"; paint(); });
  bAgg.addEventListener("click", () => { S.onDetect = "aggressive"; paint(); });
  const setRange = () => {
    const n = Math.round(+iRange.value);
    if (n >= 1 && n <= 8) S.range = n;
  };
  iRange.addEventListener("input", setRange);
  iRange.addEventListener("change", () => { setRange(); paint(); });
  bApply.addEventListener("click", () => {
    setRange();
    const c = tplCmd(S);
    if (c) emit(c);
  });
  bClear.addEventListener("click", () => { if (S.ghost >= 0) emit({ k: "tplClear", ghost: S.ghost }); });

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
    if (!down || S.type !== "guard") return;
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
    if (!moved){
      const g = pickGhost(view, d.w[0], d.w[1]);
      if (g >= 0) S.ghost = g;
      else if (S.type === "patrol") S.route = addPoint(S.route, cellAt(view, d.w));
      else if (S.type === "ambush") S.home = cellAt(view, d.w);
    } else if (S.type === "guard"){
      const w = o.toWorld(e.clientX, e.clientY);
      if (w) S.region = regionOf(view, d.w, w);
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
      surface.removeEventListener("pointerdown", onDown);
      surface.removeEventListener("pointermove", onMove);
      surface.removeEventListener("pointerup", onUp);
      btn.remove(); panel.remove(); box.remove();
    },
  };
}

export { createCommandPanel, pickGhost, regionOf, tplCmd, cellAt, addPoint, TYPES };
