// src/app/fee/view.js — economy Task 14: the fee field's only DOM code. The
// markup is index.html's <template id="tpl-fee"> (the label, the input
// [data-fee-input], SAVE [data-fee-x="save"], the note [data-fee-note]);
// this clones it into a slot per place (lobby, map, hud) and fills text
// from the model's lang keys ([data-t] = a key filled with t()).
//   on: {save(place, text)}
import { t } from "../../lang/index.js";

function createFeeView(doc, on){
  const clone = () => doc.getElementById("tpl-fee").content.firstElementChild.cloneNode(true);
  const els = new Map();   // place -> its field

  function mount(place, host){
    const el = clone();
    for (const n of el.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
    el.hidden = true;
    el.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("[data-fee-x]") : null;
      if (b) on.save(place, el.querySelector("[data-fee-input]").value);
    });
    host.append(el);
    els.set(place, el);
  }

  function render(place, p){
    const el = els.get(place);
    if (!el) return;
    el.hidden = !p.show;
    el.setAttribute("data-code", p.code);
    el.querySelector("[data-fee-note]").textContent = p.note ? t(p.note.key, p.note.args) : "";
  }

  return { mount, render, places: () => [...els.keys()] };
}

export { createFeeView };
