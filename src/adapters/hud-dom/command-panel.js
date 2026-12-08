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
//  * The panel (owned only), top to bottom: the ghosts (each in its colour;
//    the group, all picked on open), the two kinds (PATROL / AMBUSH), the
//    small live plan of the whole maze with its key, CLEAR / CLOSE. There is
//    no APPLY: a tap on the plan queues what command-orders.js says for
//    every living ghost of the group; the latest order per ghost goes out
//    on the next frames (command-queue.js) and waits until the loop accepts
//    it, so a burst loses nothing. The bait row (the backpack, command-pack.js)
//    and its message line sit under the kinds; AMBUSH is dimmed with an empty
//    pack. A {k:"bait"} intent does not go to the loop: o.onBait(intent) sends
//    it to the relay (src/app/command/bait-wiring.js); o.pack() is my own
//    backpack (my main loop's View, not the commanded maze's).
// The markup is in index.html (<template> cmdBtnTpl, cmdPanelTpl); this
// clones it and fills the texts ([data-t] = the text key, textContent only).
// The plan is drawn by command-plan.js with col / sz handed in by main.js.
import { t } from "../../lang/index.js";
import { newState, pressGhost, pressAll, allPicked, pressType, tapCell, pressClear,
         syncFromView, baitBlock, pickBait } from "./command-orders.js";
import { cellAt, nearestOpen } from "./command-panel-rules.js";
import { createPackRow, pressBait } from "./command-pack.js";
import { planLayout, planCell, drawPlan } from "./command-plan.js";
import { ICON } from "./command-plan-icons.js";
import { queueOrders, flushOrders } from "./command-queue.js";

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
 * ghost-command Task 6: o.pack() -> my backpack [{type, count}] or null;
 * o.onBait(intent) -> sent (false: not yet, it waits); say(key) shows a line.
 */
function createCommandPanel(o){
  const root = o.root, col = o.col, sz = o.sz, doc = root.ownerDocument;
  const NOOP = () => {};
  const anyMine = o.anyMine || (() => false), onWant = o.onWant || NOOP, onClose = o.onClose || NOOP;
  const onJump = o.onJump || NOOP, hasAlert = o.hasAlert || (() => false);
  const packOf = o.pack || (() => null), onBait = o.onBait || NOOP;
  let cb = null, view = null, open = false, openOnOwn = false, lastInfo = null;
  let wantOpen = false;        // openWhenOwned(): open on the next owned frame
  let S = newState(null), L = null, picked = false;   // picked: S was filled from a View
  // the orders still to go, latest per ghost (command-queue.js): sent
  // frame by frame in update(), each kept until its send is accepted
  const pending = new Map();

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
  const ALL_KEY = { true: "cmd.none", false: "cmd.all" };
  const pack = createPackRow({ row: panel.querySelector(".cmdp-items"), msg: panel.querySelector(".cmdp-msg"), doc });
  const buttons = [...panel.querySelectorAll("button")];
  const ghostBtns = [...panel.querySelectorAll("button[data-ghost]")];
  const allBtns = buttons.filter(b => b.dataset.x === "all");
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

  // the loop's answer (net: the stamped tick or false); undefined = accepted
  // a bait intent goes to the relay, the others to the loop
  const SINK = { true: (i) => onBait(i), false: (i) => (cb ? cb(i) : undefined) };
  function emit(i){ return SINK[i.k === "bait"](i); }

  // a button's data attribute -> whether its value is lit now
  const LIT = {
    ghost: (v) => S.sel.has(+v),
    type: (v) => S.type === v,
  };
  // a button's data attribute -> whether its value is dimmed now
  const OFF = { type: (v) => v === "ambush" && pickBait(packOf(), S.baitType) === null };
  const litKey = (b) => Object.keys(LIT).find(k => k in b.dataset);
  const point = (p) => p.join(",");

  // owner 2026-12-08: an empty pack turns AMBUSH off for real (disabled, not
  // only dimmed); if the last item went down as bait, the panel is back on POSITION
  const backOffAmbush = () => { if (S.type === "ambush" && OFF.type("ambush")) S.type = "position"; };

  function paintButtons(){
    backOffAmbush();
    for (const b of buttons){
      const k = litKey(b);
      if (k) b.classList.toggle("on", LIT[k](b.dataset[k]));
      if (k in OFF){
        const off = OFF[k](b.dataset[k]);
        b.toggleAttribute("data-off", off);
        b.disabled = off;
      }
    }
    pack.paint(packOf(), S);
    const gs = (view && view.ghosts) || [];
    ghostBtns.forEach((b, k) => {
      const i = +b.dataset.ghost, g = gs[i];
      b.hidden = !g;
      ghostDots[k].style.background = col.ghost(g ? g.ci : i);
    });
    // ALL reads DESELECT ALL while every living ghost is picked
    const allKey = ALL_KEY[allPicked(S, view)];
    for (const b of allBtns){ b.dataset.t = allKey; b.textContent = t(allKey); }
    const d = panel.dataset;
    d.sel = [...S.sel].join(",");
    d.type = S.type;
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
  // every open starts a fresh group: all the living ghosts of this View
  // the bait type last placed lives here, so it outlives every open (newState)
  let lastBait = null;
  const openIt = () => { open = true; S = newState(view); S.baitType = lastBait; picked = true; pack.say(null); };
  const shut = (byUser) => { open = false; wantOpen = false; onClose(byUser === true); };
  btn.addEventListener("click", () => {
    if (canOwn(view, lastInfo)){ openOnOwn = true; emit({ k: "cmd", c: { k: "own" } }); return; }
    if (!owns(view, lastInfo)){ onWant(); return; }
    if (open) shut(true); else openIt();
    sync(); paint();
  });

  // the panel's [data-x] buttons
  const ACT = {
    clear: () => pressClear(),
    all: () => pressAll(S, view),
    jump(){ onJump(); return []; },
    close(){ shut(true); sync(); return []; },
  };
  // a button's data attribute -> its press; each returns the intents it sends
  const CLICK = {
    ghost: (v) => pressGhost(S, +v),
    type: (v) => (OFF.type(v) ? [] : pressType(S, v)),
    bait: (v) => { pack.say(null); return pressBait(S, v); },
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
    const at = nearestOpen(view, cellAt(view, cell)) || cell;
    pack.say(S.type === "ambush" ? baitBlock(S, view, at, packOf()) : null);
    const out = tapCell(S, view, cell, packOf());
    const placed = out.find(i => i.k === "bait" && i.type);
    if (placed) lastBait = placed.type;
    queueOrders(pending, out);
    paint();
  }
  const stop = (e) => { e.stopPropagation(); e.preventDefault(); };
  panel.addEventListener("click", onClick);
  plan.addEventListener("pointerdown", stop);
  plan.addEventListener("pointerup", onPlanUp);

  function sync(){
    const own = canOwn(view, lastInfo), mine = owns(view, lastInfo);
    if (mine && (openOnOwn || wantOpen)){ if (!open) openIt(); openOnOwn = false; wantOpen = false; }
    // an open panel shut by a frame not mine: the same close as the player's
    // (onClose: a side maze's socket goes with it; fix round 1)
    if (!mine){ if (open) shut(false); if (!own) openOnOwn = false; }
    btn.hidden = !(own || mine || anyMine());
    btn.className = open ? "on" : "";
    panel.hidden = !open;
  }

  // off my owned maze the group and the waiting orders go (another maze's
  // ghost 0 is not this one's); a fresh group is every living ghost
  function forget(){
    pending.clear();
    S = newState(null); picked = false;
  }

  return {
    onIntent(f){ cb = f; },
    /** the HUD's call: one View per frame + HudInfo ({cmd} = I may command) */
    update(v, info){
      view = v; lastInfo = info || null; sync();
      if (!owns(view, lastInfo)) forget();
      else {
        if (!picked){ S = newState(view); picked = true; }
        flushOrders(pending, emit);
        if (open) syncFromView(S, view);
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
    /** a line under the plan: a lang key (the relay's refusal); null clears it */
    say(key){ pack.say(key); },
    /** the attack book changed: ALERT lights or dims */
    refresh: paintJump,
    /** the orders are drawn on the maze while this is true (extras.panelOpen) */
    isOpen: () => open,
    /** desktop mode Task 7: the Esc chain's close, as the panel's CLOSE */
    close(){ if (open){ shut(true); sync(); paint(); } },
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
