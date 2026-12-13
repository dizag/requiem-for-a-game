// src/app/worldmap/view.js — world-map Task 11: the world map's only DOM
// code. The markup is index.html's <template id="tpl-worldmap"> (a titled
// panel with a <canvas>); this clones it into root, fills [data-t] with
// t(), sizes the canvas to the model's bounds and paints it through the
// canvas adapter (paintWorldMap) with the theme's palette. A click on the
// canvas -> o.onClick(px, py) in canvas pixels (scaled by the box, as the
// command panel's plan). While open with a maze under attack it repaints
// every frame (pulse.js) so the red frame pulses.
import { t } from "../../lang/index.js";
import { paintWorldMap } from "../../adapters/render-canvas2d/world-map.js";
import { DEFAULTS } from "../../config/numbers.js";
import { createPulse } from "./pulse.js";
import { centreOn, hereKey } from "./scroll.js";

// the note line's text: its lang key, or nothing
const NOTE_TEXT = { true: (k) => t(k), false: () => "" };

// roots: {root, toggle} — the panel's place and the MAP button;
// o: {cellPx, palette, onToggle, onClick?, raf?, now?, pulseMs?, framePx?}
function createWorldMapView(roots, o){
  const root = roots.root;
  const doc = root.ownerDocument;
  const el = doc.getElementById("tpl-worldmap").content.firstElementChild.cloneNode(true);
  for (const n of el.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  const canvas = el.querySelector("canvas");
  // owner 2026-12-13: the line under the map (the model's note key, or none)
  const noteEl = el.querySelector("[data-map-note]");
  root.replaceChildren(el);
  root.hidden = true;
  if (roots.toggle){
    roots.toggle.textContent = t("map.toggle");
    roots.toggle.addEventListener("click", () => o.onToggle());
  }

  canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    if (!o.onClick || !r.width || !r.height) return;
    o.onClick((e.clientX - r.left) * canvas.width / r.width, (e.clientY - r.top) * canvas.height / r.height);
  });

  let shown = null;
  const win = doc.defaultView || {};
  const raf = o.raf || ((f) => win.requestAnimationFrame(f));
  const now = o.now || (() => (win.performance ? win.performance.now() : 0));
  const pulse = createPulse({ raf, now, paint: (ms) => paint(ms),
                              wanted: () => !root.hidden && !!shown && shown.cells.some((c) => c.attacked || c.here || c.goal) });
  function paint(ms){
    const b = shown.bounds, px = o.cellPx;
    const w = Math.max(1, (b.x1 - b.x0 + 1) * px), h = Math.max(1, (b.y1 - b.y0 + 1) * px);
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    paintWorldMap(canvas.getContext("2d"), shown, { cellPx: px, palette: o.palette, t: ms,
      pulseMs: o.pulseMs || DEFAULTS.WORLDMAP_PULSE_MS, framePx: o.framePx || DEFAULTS.WORLDMAP_FRAME_PX,
      pingMs: o.pingMs || DEFAULTS.WORLDMAP_PING_MS, goalMs: o.goalMs || DEFAULTS.WORLDMAP_GOAL_MS,
      tempoText: (pct) => t("map.tempo", { pct }) });
  }
  // owner 2026-12-08: the canvas scrolls in its box (.worldmap-scroll); on
  // opening, the next paint puts my square in the box's middle, once, so a
  // later redraw never undoes the player's own scrolling; owner 2026-12-09:
  // the map is always open, so moving to another square centres it again
  const box = canvas.parentElement;
  let centre = false, centredAt = "";
  function scrollHome(){
    const to = centre && shown && box ? centreOn(shown, o.cellPx, { w: box.clientWidth, h: box.clientHeight }) : null;
    if (!to) return;
    box.scrollLeft = to.left; box.scrollTop = to.top; centre = false; centredAt = hereKey(shown);
  }
  function showNote(key){
    if (!noteEl) return;
    noteEl.textContent = NOTE_TEXT[!!key](key);
    noteEl.hidden = !key;
  }
  function render(model){
    shown = model;
    showNote(model.note);
    const k = hereKey(model);
    if (k !== "" && k !== centredAt) centre = true;
    paint(now()); scrollHome(); pulse.kick();
  }
  function show(open){ root.hidden = !open; centre = open === true; scrollHome(); pulse.kick(); }
  return { render, show };
}

export { createWorldMapView };
