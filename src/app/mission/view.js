// src/app/mission/view.js — economy Task 15: the delivery window's only DOM
// code. The markup is index.html's <template id="tpl-mission"> (the title,
// the package's name, [data-mission-to] the square's name, [data-mission-way]
// the way there, [data-mission-reward],
// [data-mission-left] the time left, [data-mission-note] the paid / gone
// text); this clones it into the host (#missionWin) and fills text from the
// model's lang keys ([data-t] = a key filled with t()).
import { t } from "../../lang/index.js";
import { createFold } from "./fold.js";

const PARTS = ["to", "way", "reward", "left", "note"];

function createMissionView(doc, host, storage = null){
  const win = doc.getElementById("tpl-mission").content.firstElementChild.cloneNode(true);
  for (const n of win.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  for (const n of win.querySelectorAll("[data-t-aria]")) n.setAttribute("aria-label", t(n.getAttribute("data-t-aria")));
  // minimize / expand: a data attribute the CSS reads; the buttons must not
  // reach the game's input (stage taps), so their events stop here
  const fold = createFold(storage);
  const paint = () => win.setAttribute("data-folded", String(fold.folded));
  const FOLD = { min: () => fold.set(true), max: () => fold.set(false) };
  for (const type of ["pointerdown", "touchstart", "mousedown"]) win.addEventListener(type, (e) => { if (e.target.closest("[data-fold-x]")) e.stopPropagation(); });
  win.addEventListener("click", (e) => {
    const b = e.target.closest("[data-fold-x]");
    if (!b) return;
    e.stopPropagation();
    FOLD[b.getAttribute("data-fold-x")]();
    paint();
  });
  paint();
  win.hidden = true;
  if (host) host.append(win);
  const part = Object.fromEntries(PARTS.map((k) => [k, win.querySelector("[data-mission-" + k + "]")]));

  // p: MissionModel.panel(now); a part without a key hides
  function render(p){
    win.hidden = !p.open;
    for (const k of PARTS){
      part[k].hidden = !p[k];
      part[k].textContent = p[k] ? t(p[k].key, p[k].args) : "";
    }
  }

  // desktop mode Task 7: the Esc chain's closer — the window shown and
  // expanded; Esc minimizes it (the delivery itself goes on)
  const isOpen = () => !win.hidden && !fold.folded;
  const close = () => { fold.set(true); paint(); };

  return { render, isOpen, close };
}

export { createMissionView };
