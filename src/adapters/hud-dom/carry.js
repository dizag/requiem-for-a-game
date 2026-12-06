// src/adapters/hud-dom/carry.js — owner 2026-12-06: "the package I carry" as
// a still icon by the hearts (#carry in the page: a label and a canvas),
// not a mark floating above my hero (it shook as the hero moved). It reads
// only the View: the mission entry's carried list (plugins/mission/index.js
// viewData) and my seat v.me. The icon is the package's own drawing
// (mission/view.js drawParcel) in the skin's parcel colours; words via t().
// A page without #carry (the admin page) gets a no-op.
import { t } from "../../lang/index.js";
import { drawParcel } from "../../plugins/mission/view.js";

const ICON_SIDE = 0.8;    // the package's side, a part of the canvas

// v -> do I carry a package now
const carriesMe = (v) => {
  const m = v && v.plugins && v.plugins.mission;
  return !!(m && m.carried && m.carried.some((c) => c.id === v.me));
};

function createCarryHud(doc, parcel){
  const row = doc.getElementById ? doc.getElementById("carry") : null;
  if (!row) return { update(){} };
  const label = row.querySelector(".hud-label"), cv = row.querySelector("canvas");
  let painted = false, shown = null;
  function paint(){
    const ctx = parcel && cv && cv.getContext ? cv.getContext("2d") : null;
    if (!ctx) return;
    drawParcel(ctx, cv.width / 2, cv.height / 2, Math.min(cv.width, cv.height) * ICON_SIDE, parcel);
    painted = true;
  }
  function update(v){
    const on = carriesMe(v);
    if (on === shown) return;
    shown = on;
    if (on && !painted) paint();
    if (on && label) label.textContent = t("hud.carry");
    row.hidden = !on;
  }
  return { update };
}

export { createCarryHud, carriesMe };
