// src/app/mission/view.js — economy Task 15: the delivery window's only DOM
// code. The markup is index.html's <template id="tpl-mission"> (the title,
// the package's name, [data-mission-to] the square's name, [data-mission-way]
// the way there, [data-mission-reward],
// [data-mission-left] the time left, [data-mission-note] the paid / gone
// text); this clones it into the host (#missionWin) and fills text from the
// model's lang keys ([data-t] = a key filled with t()).
import { t } from "../../lang/index.js";

const PARTS = ["to", "way", "reward", "left", "note"];
// an arg that is itself a {key, args} (a leg of the way) is said first
const said = (args) => Object.fromEntries(Object.entries(args || {})
  .map(([k, v]) => [k, v && typeof v === "object" && v.key ? t(v.key, v.args) : v]));

function createMissionView(doc, host){
  const win = doc.getElementById("tpl-mission").content.firstElementChild.cloneNode(true);
  for (const n of win.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  win.hidden = true;
  if (host) host.append(win);
  const part = Object.fromEntries(PARTS.map((k) => [k, win.querySelector("[data-mission-" + k + "]")]));

  // p: MissionModel.panel(now); a part without a key hides
  function render(p){
    win.hidden = !p.open;
    for (const k of PARTS){
      part[k].hidden = !p[k];
      part[k].textContent = p[k] ? t(p[k].key, said(p[k].args)) : "";
    }
  }

  return { render };
}

export { createMissionView };
