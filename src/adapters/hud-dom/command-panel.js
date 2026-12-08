// src/adapters/hud-dom/command-panel.js — the owner's COMMAND (ghost
// control) panel (spec 2026-11-29-command-panel-design, Task 4).
// An Input adapter (src/ports/input.js): it turns clicks into core commands
// and hands them to the loop as {k:"cmd", c} intents, the same command path
// every other input uses (net: sendCmd, solo/dev: the local queue). It reads
// only the frozen View (src/core/view.js) and the HudInfo the loop gives the
// HUD; never the world.
//
//  * The win screen of a conquest maze I won (my seat is the owner and I may
//    send commands): a COMMAND button that sends {k:"own"}. Once the maze is
//    owned the same button opens / closes the panel; the panel opens by
//    itself right after the own the button asked for.
//  * Siege Task 19: the same in commander mode (HudInfo.commander: a
//    watcher of a maze this tab owns; the loop sends its commands as XC).
//  * The panel (owned only), top to bottom: the ghosts (each in its colour),
//    the four types, onDetect + the modifiers, the small live plan of the
//    whole maze with its key, CLEAR / CLOSE. There is no APPLY: each press
//    and each tap on the plan queues what command-orders.js says; the
//    latest order per ghost goes out on the next frames (command-queue.js)
//    and waits until the loop accepts it, so a burst loses nothing.
//    The panel keeps one memo ({ghost: {type, onDetect}}) for every press,
//    so picking a ghost again brings back its order. Once nothing waits for
//    the picked ghost and its last send has had time to land (settle), the
//    panel re-reads its order from the View (a refused order, or one
//    changed by a second tab or the commander, shows; final review M2).
//    The modifiers are dimmed (data-ready) until the order is complete.
// The markup is in index.html (<template> cmdBtnTpl, cmdPanelTpl); this
// clones it and fills the texts ([data-t] = the text key, textContent only).
// The plan is drawn by command-plan.js with col / sz handed in by main.js.
import { t } from "../../lang/index.js";
import { newState, pressGhost, pressType, pressDetect, pressMod, tapCell, pressClear,
         DETECT_TYPES, orderReady, settleTick, rewindSettle, syncFromView } from "./command-orders.js";
import { planLayout, planCell, drawPlan } from "./command-plan.js";
import { ICON } from "./command-plan-icons.js";
import { queueOrders, flushOrders, accepted } from "./command-queue.js";

/**
 * @param {Object} o
 * @param {HTMLElement} o.root  where the COMMAND button and the panel go
 * @param {{ghost:function(number):string, hero:function(number):string,
 *          ours:string, foreign:string, wall:string}} o.col  the plan's colours
 * @param {{fadeAlpha:number, heroR:number, meR:number, ghostSize:number,
 *          ringGap:number, iconSize:number}} o.sz  the plan's sizes (% values)
 * remote-command Task 5, all optional: o.anyMine() -> I own a maze (the
 * button shows on any view then); o.onWant() a click on a view I may not
 * command (CommandTarget.want); o.onClose(byUser) the panel shut (byUser: the
 * player's own close, else a frame not mine).
 * Task 6: the ALERT button on top: o.onJump() a click, o.hasAlert() lights
 * it (data-off when false); refresh() repaints that when the book changes.
 */
function createCommandPanel(o){
  const root = o.root, col = o.col, sz = o.sz, doc = root.ownerDocument;
  const NOOP = () => {};
  const anyMine = o.anyMine || (() => false), onWant = o.onWant || NOOP, onClose = o.onClose || NOOP;
  const onJump = o.onJump || NOOP, hasAlert = o.hasAlert || (() => false);
  let cb = null, view = null, open = false, openOnOwn = false, lastInfo = null;
  let wantOpen = false;        // openWhenOwned(): open on the next owned frame
  let S = newState(), memo = {}, L = null;
  // the orders still to go, latest per ghost (command-queue.js): sent
  // frame by frame in update(), each kept until its send is accepted
  const pending = new Map();
  // ghost -> the tick from which the View's order counts again (settleTick)
  const settle = new Map();
  let lastTick = null;                      // the View tick last seen (rewindSettle)

  // the markup is index.html's cmdBtnTpl / cmdPanelTpl; [data-t] = text key
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);
  const fill = (el) => {
    const all = [el, ...el.querySelectorAll("[data-t]")].filter(e => e.dataset.t);
    for (const e of all) e.textContent = t(e.dataset.t);
  };
  const btn = clone("cmdBtnTpl"), panel = clone("cmdPanelTpl");
  fill(btn); fill(panel);
  const plan = panel.querySelector("canvas.cmdp-plan"), planBox = plan.parentNode;
  // the "Commanding: maze N" line on top (title(n); no number hides it)
  const titleEl = panel.querySelector(".cmdp-title");
  const TITLE = { true: (n) => t("cmd.commanding", { n }), false: () => "" };
  if (titleEl) titleEl.hidden = true;
  const ctx = plan.getContext("2d");
  const buttons = [...panel.querySelectorAll("button")];
  const ghostBtns = [...panel.querySelectorAll("button[data-ghost]")];
  for (const b of ghostBtns)
    b.querySelector(".cmdp-gn").textContent = t("cmd.ghostN", { n: +b.dataset.ghost + 1 });
  const ghostDots = ghostBtns.map(b => b.querySelector(".cmdp-dot"));   // looked up once
  const jumpBtns = buttons.filter(b => b.dataset.x === "jump");
  const paintJump = () => { for (const b of jumpBtns) b.toggleAttribute("data-off", !hasAlert()); };
  paintJump();
  btn.hidden = true; panel.hidden = true;
  root.append(btn, panel);
  // the key under the plan: the plan's own icons, in the key's CSS colour
  // (read once the panel is in the page)
  const dpr = () => doc.defaultView.devicePixelRatio || 1;
  for (const c of panel.querySelectorAll("canvas[data-icon]")){
    const k = c.getContext("2d"), w = c.width, h = w / 2, d = dpr();
    c.style.width = c.style.height = w + "px";          // CSS px; the backing store at dpr
    c.width = c.height = Math.round(w * d);
    k.setTransform(d, 0, 0, d, 0, 0);
    k.strokeStyle = doc.defaultView.getComputedStyle(c).color || col.ours;
    k.lineWidth = 1;
    ICON[c.dataset.icon](k, h, h, h - 1);
  }

  // the loop's answer (net: the stamped tick or false); undefined = accepted.
  // An accepted ghost order sets that ghost's settle tick (M2)
  function emit(i){
    const r = cb ? cb(i) : undefined;
    if (accepted(r) && i.c && i.c.ghost >= 0) settle.set(i.c.ghost, settleTick(r, view.tick));
    return r;
  }

  // a button's data attribute -> whether its value is lit now
  const LIT = {
    ghost: (v) => S.ghost === +v,
    type: (v) => S.type === v,
    detect: (v) => S.onDetect === v && Object.hasOwn(DETECT_TYPES, S.type),
    mod: (v) => S.mod === v,
  };
  const litKey = (b) => Object.keys(LIT).find(k => k in b.dataset);
  const point = (p) => p.join(",");

  function paintButtons(){
    for (const b of buttons){
      const k = litKey(b);
      if (k) b.classList.toggle("on", LIT[k](b.dataset[k]));
    }
    const gs = (view && view.ghosts) || [];
    ghostBtns.forEach((b, k) => {
      const i = +b.dataset.ghost, g = gs[i];
      b.hidden = !g;
      ghostDots[k].style.background = col.ghost(g ? g.ci : i);
    });
    const d = panel.dataset;
    d.ready = orderReady(S) ? "1" : "";
    d.ghost = S.ghost >= 0 ? String(S.ghost) : "";
    d.type = S.type || "";
    d.mod = S.mod;
    d.onDetect = S.onDetect;
    d.region = S.region ? point(S.region) : "";
    d.route = S.route.map(point).join(";");
    d.home = S.home ? point(S.home) : "";
  }

  // the plan box takes the panel's width and the maze's shape (its height
  // is capped in CSS); L, the dataset and taps are in CSS px, the backing
  // store is CSS px x devicePixelRatio
  function paintPlan(){
    if (!view || !view.maze) return;
    const shape = view.cols + " / " + view.rows;
    if (planBox.style.aspectRatio !== shape) planBox.style.aspectRatio = shape;
    if (!planBox.clientWidth) return;
    L = planLayout(view.cols, view.rows, planBox.clientWidth, planBox.clientHeight);
    const d = dpr(), bw = Math.round(L.w * d), bh = Math.round(L.h * d);
    if (plan.width !== bw || plan.height !== bh){
      plan.width = bw; plan.height = bh;
      plan.style.width = L.w + "px"; plan.style.height = L.h + "px";
    }
    plan.dataset.cell = String(L.cell);
    plan.dataset.cols = String(view.cols);
    plan.dataset.rows = String(view.rows);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, L.w, L.h);
    drawPlan(ctx, view, S, L, col, sz, seenFrom(view, lastInfo));
  }

  function paint(){
    if (!open) return;
    paintButtons();
    paintPlan();
  }

  // Task 19: the commander (watching my maze, its commands go as XC) is the
  // owner too — a watcher has no seat of its own (v.me is only a fallback)
  const isOwner = (v, info) => !!(v && v.conquest && info && info.cmd &&
                                  (info.commander || v.me === v.conquest.ownerSeat));
  const canOwn = (v, info) => isOwner(v, info) && v.mode === "conquest" &&
                              v.state === "win" && v.conquest.conquered;
  const owns = (v, info) => isOwner(v, info) && v.mode === "owned";
  // the seat the plan's hero marks are seen from: the commander (a watcher,
  // no seat) sees them from the owner seat (M7)
  const SEEN = { true: (v) => v.conquest.ownerSeat, false: (v) => v.me };
  const seenFrom = (v, info) => SEEN[!!(info && info.commander && v.conquest)](v);

  // the panel shuts: onClose(byUser), true for the player's own (the button,
  // CLOSE), false for a frame not mine (sync)
  const shut = (byUser) => { open = false; wantOpen = false; onClose(byUser === true); };
  btn.addEventListener("click", () => {
    if (canOwn(view, lastInfo)){ openOnOwn = true; emit({ k: "cmd", c: { k: "own" } }); return; }
    if (!owns(view, lastInfo)){ onWant(); return; }
    if (open) shut(true); else open = true;
    sync(); paint();
  });

  // the panel's [data-x] buttons
  const ACT = {
    clear: () => pressClear(S, memo),
    jump(){ onJump(); return []; },
    close(){ shut(true); sync(); return []; },
  };
  // a button's data attribute -> its press; each returns the intents it sends
  const CLICK = {
    ghost: (v) => pressGhost(S, view, +v, memo),
    type: (v) => pressType(S, v, memo),
    detect: (v) => pressDetect(S, v, memo),
    mod: (v) => pressMod(S, v, memo),
    x: (v) => (Object.hasOwn(ACT, v) ? ACT[v]() : []),
  };
  function onClick(e){
    const b = e.target && e.target.closest ? e.target.closest("button") : null;
    if (!b || !panel.contains(b)) return;
    const key = Object.keys(CLICK).find(k => k in b.dataset);
    if (!key) return;
    queueOrders(pending, CLICK[key](b.dataset[key]));
    paint();
  }
  // a tap on the plan: plan px -> cell -> tapCell; never reaches the maze
  function onPlanUp(e){
    e.stopPropagation(); e.preventDefault();
    if (!open || !view || !L) return;
    const r = plan.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const cell = planCell(L, view, (e.clientX - r.left) * L.w / r.width,
                                   (e.clientY - r.top) * L.h / r.height);
    if (!cell) return;
    queueOrders(pending, tapCell(S, view, cell, memo));
    paint();
  }
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
  panel.addEventListener("click", onClick);
  plan.addEventListener("pointerdown", stop);
  plan.addEventListener("pointerup", onPlanUp);

  function sync(){
    const own = canOwn(view, lastInfo), mine = owns(view, lastInfo);
    if (mine && (openOnOwn || wantOpen)){ open = true; openOnOwn = false; wantOpen = false; }
    // an open panel shut by a frame not mine: the same close as the player's
    // (onClose: a side maze's socket goes with it; fix round 1)
    if (!mine){ if (open) shut(false); if (!own) openOnOwn = false; }
    btn.hidden = !(own || mine || anyMine());
    btn.className = open ? "on" : "";
    panel.hidden = !open;
  }

  // off my owned maze the picked ghost, the memo and the waiting orders go
  // (another maze's ghost 0 is not this one's)
  function forget(){
    pending.clear(); settle.clear(); lastTick = null;
    if (S.ghost >= 0 || Object.keys(memo).length){ S = newState(); memo = {}; }
  }

  return {
    onIntent(f){ cb = f; },
    /** the HUD's call: one View per frame + HudInfo ({cmd} = I may command) */
    update(v, info){
      view = v; lastInfo = info || null; sync();
      if (!owns(view, lastInfo)) forget();
      else {
        lastTick = rewindSettle(settle, lastTick, view.tick);
        flushOrders(pending, emit);
        if (open) syncFromView(S, view, pending.has(S.ghost), settle.get(S.ghost));
      }
      paint();
    },
    /** the maze's world-map number for the top line; null hides it */
    title(n){
      if (!titleEl) return;
      const has = Number.isInteger(n);
      titleEl.textContent = TITLE[has](n);
      titleEl.hidden = !has;
    },
    /** the attack book changed: ALERT lights or dims */
    refresh: paintJump,
    /** the orders are drawn on the maze while this is true (extras.panelOpen) */
    isOpen: () => open,
    /** the panel opens by itself on the next View I own (a maze picked on the map) */
    openWhenOwned(){ wantOpen = true; sync(); paint(); },
    /** another maze from now: forget() and close; the last View goes too */
    reset(){
      forget();
      open = false; openOnOwn = false; wantOpen = false; view = null; lastInfo = null;
      sync();
    },
    dispose(){
      cb = null;
      panel.removeEventListener("click", onClick);
      plan.removeEventListener("pointerdown", stop);
      plan.removeEventListener("pointerup", onPlanUp);
      btn.remove(); panel.remove();
    },
  };
}

export { createCommandPanel };
