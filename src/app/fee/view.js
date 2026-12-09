// src/app/fee/view.js — economy Task 14: the fee field's only DOM code. The
// markup is index.html's <template id="tpl-fee"> (the range input
// [data-fee-input], its value [data-fee-val], the button named for the fee
// [data-fee-x="save"], the note [data-fee-note]);
// this clones it into a slot per place (lobby, map, hud) and fills text
// from the model's lang keys ([data-t] = a key filled with t()).
//   on: {save(place, text)}
import { t } from "../../lang/index.js";
import { setBusy } from "../wait/busy.js";

function createFeeView(doc, on){
  const clone = () => doc.getElementById("tpl-fee").content.firstElementChild.cloneNode(true);
  const els = new Map();   // place -> its field

  function mount(place, host){
    const el = clone();
    for (const n of el.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
    const input = el.querySelector("[data-fee-input]"), val = el.querySelector("[data-fee-val]");
    el.hidden = true;
    // dragging: the value shows before it is saved
    el.addEventListener("input", () => { val.textContent = input.value; });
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
    const input = el.querySelector("[data-fee-input]");
    input.min = String(p.min); input.max = String(p.max); input.step = String(p.step);
    input.value = String(p.v);
    el.querySelector("[data-fee-val]").textContent = String(p.v);
    setBusy(el.querySelector("[data-fee-x]"), p.busy);
    el.querySelector("[data-fee-note]").textContent = p.note ? t(p.note.key, p.note.args) : "";
  }

  return { mount, render, places: () => [...els.keys()] };
}

export { createFeeView };
