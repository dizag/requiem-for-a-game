// src/app/tempo/view.js — maze tempo Task 8: the tempo slider's only DOM
// code. The markup is index.html's template tpl-tempo (the label, the
// range input [data-tempo-input], its value [data-tempo-val], SET
// [data-tempo-x="save"], the note [data-tempo-note]); this clones it into a
// slot per place (lobby, map, hud) and fills text from the model's lang
// keys ([data-t] = a key filled with t()).
//   on: {save(place, v)}
import { t } from "../../lang/index.js";
import { setBusy } from "../wait/busy.js";

const PCT = "%";

function createTempoView(doc, on){
  const clone = () => doc.getElementById("tpl-tempo").content.firstElementChild.cloneNode(true);
  const els = new Map();   // place -> its slider

  function mount(place, host){
    const el = clone();
    const input = el.querySelector("[data-tempo-input]"), val = el.querySelector("[data-tempo-val]");
    for (const n of el.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
    el.hidden = true;
    // dragging: the value shows before SET
    el.addEventListener("input", () => { val.textContent = input.value + PCT; });
    el.addEventListener("click", (e) => {
      const b = e.target && e.target.closest ? e.target.closest("[data-tempo-x]") : null;
      if (b) on.save(place, Number(input.value));
    });
    host.append(el);
    els.set(place, el);
  }

  function render(place, p){
    const el = els.get(place);
    if (!el) return;
    const input = el.querySelector("[data-tempo-input]");
    el.hidden = !p.show;
    el.setAttribute("data-code", p.code);
    input.min = String(p.min); input.max = String(p.max); input.step = String(p.step);
    input.value = String(p.v);
    input.disabled = p.locked;
    el.querySelector("[data-tempo-x]").disabled = p.locked;
    setBusy(el.querySelector("[data-tempo-x]"), p.busy);
    el.querySelector("[data-tempo-val]").textContent = p.v + PCT;
    el.querySelector("[data-tempo-note]").textContent = p.note ? t(p.note.key, p.note.args) : "";
  }

  return { mount, render, places: () => [...els.keys()] };
}

export { createTempoView };
