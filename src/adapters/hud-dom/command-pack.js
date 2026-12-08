// src/adapters/hud-dom/command-pack.js — the COMMAND panel's bait row and its
// short message line (ghost-command Task 6). The row shows the backpack's
// items (the AMBUSH bait is one of them); the picked one is lit. The markup
// is the page's <template id="cmdPackItemTpl"> (textContent only here). The
// line under the plan (.cmdp-msg) says why the bait cannot go down: a lang
// key (cmd.bait.*, or the relay's refused.*), "" hides it.
// Inert without its row / line (a page or a test without them).
import { t } from "../../lang/index.js";
import { pickBait } from "./command-bait.js";

const NO_ITEMS = Object.freeze([]);
// an item type's name text: art.<type> (the same key as the pack strip, hud-dom/pack.js)
const artKey = (type) => "art." + type;

/** a press on an item: it is the bait of the next AMBUSH tap */
function pressBait(S, type){
  S.baitType = type;
  return [];
}

// by "the row exists": the item buttons it holds, none otherwise
const ITEMS = { true: (row) => [...row.querySelectorAll("button")], false: () => NO_ITEMS };

/**
 * @param {Object} o
 * @param {?HTMLElement} o.row  where the items go (.cmdp-pack)
 * @param {?HTMLElement} o.msg  the message line (.cmdp-msg)
 * @param {Document} o.doc
 */
function createPackRow({ row, msg, doc }){
  let shape = null, note = null;
  const itemTpl = () => doc.getElementById("cmdPackItemTpl").content.firstElementChild;
  const build = (s) => {
    const b = itemTpl().cloneNode(true);
    b.dataset.bait = s.type;
    b.querySelector(".cmdp-in").textContent = t(artKey(s.type));
    b.querySelector(".cmdp-ic").textContent = "×" + s.count;
    return b;
  };
  const items = () => ITEMS[!!row](row);
  function show(key){
    if (!msg) return;
    msg.textContent = key ? t(key) : "";
    msg.hidden = !key;
  }
  return {
    /** the pack ([{type, count}] or null) and the panel state: items, lit one, message */
    paint(pack, S){
      const slots = (Array.isArray(pack) ? pack : NO_ITEMS).filter(s => s.count > 0);
      const sig = slots.map(s => s.type + ":" + s.count).join(",");
      if (row && sig !== shape){
        row.replaceChildren(...slots.map(build));
        shape = sig;
      }
      const lit = pickBait(slots, S.baitType);
      for (const b of items()) b.classList.toggle("on", b.dataset.bait === lit);
      show(note || (lit === null ? "cmd.bait.none" : ""));
    },
    /** a one-off message (null clears it) until the next one */
    say(key){ note = key || null; show(note); },
    buttons: items,
  };
}

export { createPackRow, pressBait };
