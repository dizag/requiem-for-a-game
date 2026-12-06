// src/app/admin/card-view.js — admin world map Task 3: the square card's
// and the world map note's only DOM code. The markup is admin.html's
// admSquareTpl (three groups: square, maze, live) and admFactTpl (one row:
// label, value); this clones them into #squareCard and fills the rows
// {key, value, params?} (square-card.js) with t(key, params). A group is
// rewritten only when its rows changed (the live group comes every frame).
// worldNote(key, params): the line under the world map ("" = none);
// reveal(): scrolls the watch into view (a square picked on the map).
import { t } from "../../lang/index.js";

const field = (el, f) => el.querySelector('[data-f="' + f + '"]');
const shown = (v) => (v === null || v === undefined ? "—" : String(v));

function createCardView(doc){
  const $ = (id) => doc.getElementById(id);
  const clone = (id) => $(id).content.firstElementChild.cloneNode(true);
  let el = null, was = {};

  function rowEl(r){
    const tr = clone("admFactTpl");
    field(tr, "label").textContent = t(r.key, r.params);
    field(tr, "value").textContent = shown(r.value);
    return tr;
  }
  function fill(group, rows){
    const key = JSON.stringify(rows);
    if (was[group] === key) return;
    was[group] = key;
    field(card(), group).replaceChildren(...rows.map(rowEl));
  }
  // the card, cloned on first use after a clear
  function card(){
    if (el) return el;
    el = clone("admSquareTpl");
    for (const n of el.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
    $("squareCard").replaceChildren(el);
    return el;
  }

  return {
    square(rows, note){
      field(card(), "note").textContent = note ? t(note) : "";
      fill("square", rows);
    },
    maze(rows){ fill("maze", rows); },
    live(rows){ fill("live", rows); },
    clear(){ el = null; was = {}; $("squareCard").replaceChildren(); },
    worldNote(key, params){ field($("world"), "note").textContent = key ? t(key, params) : ""; },
    reveal(){ const w = $("watch"); if (w.scrollIntoView) w.scrollIntoView({ behavior: "smooth", block: "start" }); },
  };
}

export { createCardView };
