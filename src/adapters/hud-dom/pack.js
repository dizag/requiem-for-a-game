// src/adapters/hud-dom/pack.js — the artifacts' part of the HUD (artifacts
// spec 2026-11-22 §6.10, plan Task 11): the pack strip (#pack) and the row of
// hearts (#hp), both already in the page (index.html, a bar under the
// canvas, not over it), their pieces cloned
// from the page's <template>s (tpl-pack-slot, tpl-heart): no HTML here.
//   a slot   an icon canvas (the skin's drawing of the row's icon), the
//            count, the shield's points (.pack-hp, hidden when none) and a
//            time bar (.pack-time > .pack-bar, hidden when not timed); the
//            selected slot has class `sel`; its title is the art.<type> text;
//            the selected timed slot shows whether it runs (.pack-run, the
//            text hud.packOn / hud.packOff, class `run` on the slot while
//            on; hidden on every other slot: follow-up 2026-11-22, a timed
//            slot starts only by the use button)
//   hearts   hpMax canvases, the first hp with class `on`
// A tap / click on a slot picks that slot directly (owner 2026-12-08): the
// intent {k:"pick", i, from, n} (from = the selected slot, or the slot a
// pick still on its way asked for; n = the slots); a tap elsewhere on the
// strip is {k:"next"}. One handler (onIntent: a later call replaces it,
// src/ports/input.js). It reads
// only the View's artifacts entry (plugins/artifacts/view.js viewData); a
// page without #pack / #hp (the admin page) gets a no-op. Words via t().
//   opts.sprites  the skin's drawings {name: fn(ctx,x,y,size,theme)}, with
//                 a `box` fallback (assets-pixelnight/artifacts.js DRAW)
//   opts.art      the drawings' colours (the assets' "art")
import { t } from "../../lang/index.js";

const PCT = 100;
const NO_SPRITES = Object.freeze({});
// by "the slot runs": the marker's text key
const RUN_KEY = { true: "hud.packOn", false: "hud.packOff" };

// a type's name text: art.<type> (en.js / bg.js)
const artKey = (type) => "art." + type;
const pick = (el, cls) => el.querySelector("." + cls);
const cloneTpl = (doc, id) => {
  const tpl = doc.getElementById(id);
  return tpl ? tpl.content.firstElementChild.cloneNode(true) : null;
};
const setText = (el, s) => { if (el && el.textContent !== s) el.textContent = s; };

// draw the skin's picture `name` into a canvas, centred, full size
function paint(cv, name, sprites, art){
  const f = sprites[name] ?? sprites.box;
  if (!f || !cv || !cv.getContext) return;
  const ctx = cv.getContext("2d");
  if (!ctx) return;
  if (ctx.clearRect) ctx.clearRect(0, 0, cv.width, cv.height);
  f(ctx, cv.width / 2, cv.height / 2, Math.min(cv.width, cv.height), art);
}

function createPackHud(doc, opts = {}){
  const sprites = opts.sprites || NO_SPRITES, art = opts.art || {};
  const strip = doc.getElementById ? doc.getElementById("pack") : null;
  const row = doc.getElementById ? doc.getElementById("hp") : null;
  let cb = null;                       // the one handler (the current loop's)
  let slots = [], shape = "", hearts = [], heartsMax = -1;
  let sel = 0, want = null;            // the shown selection; a pick on its way

  // the slot index under a tap, -1 when the tap is not on a slot
  const slotAt = (e) => {
    const el = e && e.target && e.target.closest ? e.target.closest(".pack-slot") : null;
    return el ? slots.indexOf(el) : -1;
  };
  // a second tap on the slot already asked for starts again from the shown
  // selection (a lost code never leaves the picks off by one)
  const pickFrom = (i) => (want === null || want === i ? sel : want);
  const onTap = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (!cb) return;
    const i = slotAt(e);
    if (i < 0){ cb({ k: "next" }); return; }
    cb({ k: "pick", i, from: pickFrom(i), n: slots.length });
    want = i === sel ? null : i;
  };
  if (strip) strip.addEventListener("pointerdown", onTap);

  // the label stays the first child; the slots / hearts come after it
  const label = (el) => (el ? el.firstElementChild : null);

  function build(pack){
    slots = pack.map((s) => {
      const el = cloneTpl(doc, "tpl-pack-slot");
      if (el) paint(pick(el, "pack-icon"), s.icon, sprites, art);
      return el;
    }).filter(Boolean);
    strip.replaceChildren(...[label(strip)].filter(Boolean), ...slots);
  }
  function fill(el, s, on){
    el.classList.toggle("sel", on);
    el.title = t(artKey(s.type));
    setText(pick(el, "pack-count"), String(s.count));
    const hp = pick(el, "pack-hp"), time = pick(el, "pack-time");
    if (hp){ hp.hidden = s.hp == null; setText(hp, s.hp == null ? "" : String(s.hp)); }
    const timed = s.full != null && s.left != null && s.full > 0;
    if (time){
      time.hidden = !timed;
      const bar = pick(time, "pack-bar");
      if (bar && timed) bar.style.width = Math.round(PCT * s.left / s.full) + "%";
    }
    runMark(el, timed && on, s.on === true);
  }
  // the selected timed slot's marker: on or off
  function runMark(el, shown, running){
    el.classList.toggle("run", shown && running);
    const mark = pick(el, "pack-run");
    if (!mark) return;
    mark.hidden = !shown;
    setText(mark, shown ? t(RUN_KEY[running]) : "");
  }
  function packStrip(a){
    const key = a.pack.map((s) => s.type + ":" + s.icon).join(",");
    if (key !== shape){ shape = key; build(a.pack); want = null; }
    sel = a.sel;
    if (want === sel) want = null;
    setText(label(strip), t("hud.pack"));
    a.pack.forEach((s, i) => { if (slots[i]) fill(slots[i], s, i === a.sel); });
    strip.hidden = false;
  }
  function heartRow(a){
    if (a.hpMax !== heartsMax){
      heartsMax = a.hpMax;
      hearts = [];
      for (let i = 0; i < a.hpMax; i++){
        const el = cloneTpl(doc, "tpl-heart");
        if (!el) break;
        paint(el, "heart", sprites, art);
        hearts.push(el);
      }
      row.replaceChildren(...[label(row)].filter(Boolean), ...hearts);
    }
    hearts.forEach((el, i) => el.classList.toggle("on", i < a.hp));
    setText(label(row), t("hud.hp", { hp: a.hp, max: a.hpMax }));
    row.hidden = false;
  }

  function update(a){
    if (strip){ if (a) packStrip(a); else strip.hidden = true; }
    if (row){ if (a) heartRow(a); else row.hidden = true; }
  }
  function dispose(){
    cb = null;
    if (strip && strip.removeEventListener) strip.removeEventListener("pointerdown", onTap);
  }
  return { update, onIntent(f){ cb = f; }, dispose };
}

export { createPackHud };
