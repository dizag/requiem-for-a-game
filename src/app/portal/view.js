// src/app/portal/view.js — world-map Task 10: the portal's only DOM code.
// The markup is in index.html's <template> elements: tpl-portal (the owner
// line; ATTACK, TRANSIT, BACK), tpl-portal-pay (the fee and balance line;
// PAY, BACK) and tpl-transit-note (who passes through my maze; GHOSTS
// ATTACK). This clones them and fills text from the model's lang keys
// ({label: {key, args}, buttons, stats?}); [data-t] = a key filled with t(),
// [data-stat] = a stat line (economy Task 13) filled from m.stats, hidden
// when the model has none,
// [data-x] = a button id. A button not in m.buttons is hidden; PAY is
// disabled when m.canPay is false. A click calls on.pick(id), or
// on.unleash(code, seat) on a notice.
import { t } from "../../lang/index.js";

// a panel kind -> its template
const TPL = { choice: "tpl-portal", pay: "tpl-portal-pay", notice: "tpl-portal" };

function createPortalView(roots, on){
  const panel = roots.panel, notes = roots.notes;
  const doc = panel.ownerDocument;
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);

  function fill(el, m){
    for (const n of el.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
    el.querySelector(".portal-who").textContent = t(m.label.key, m.label.args);
    for (const n of el.querySelectorAll("[data-stat]")) {
      const s = m.stats && m.stats[n.getAttribute("data-stat")];
      n.hidden = !s;
      n.textContent = s ? t(s.key, s.args) : "";
    }
    for (const b of el.querySelectorAll("[data-x]")) b.hidden = !m.buttons.includes(b.getAttribute("data-x"));
    const pay = el.querySelector('[data-x="pay"]');
    if (pay) pay.disabled = m.canPay === false;
    return el;
  }
  const show = (kind) => (m) => { panel.replaceChildren(fill(clone(TPL[kind]), m)); panel.hidden = false; };
  function hide(){ panel.replaceChildren(); panel.hidden = true; }
  panel.addEventListener("click", (e) => {
    const b = e.target.closest("[data-x]");
    if (b && !b.disabled) on.pick(b.getAttribute("data-x"));
  });

  // the owner's notices, one per (code, seat)
  const noteKey = (code, seat) => code + "#" + seat;
  const noteOf = (code, seat) =>
    Array.from(notes.children).find((n) => n.getAttribute("data-key") === noteKey(code, seat)) || null;
  function note(m){
    const el = fill(clone("tpl-transit-note"), m);
    el.setAttribute("data-key", noteKey(m.code, m.seat));
    el.setAttribute("data-code", m.code);
    el.setAttribute("data-seat", String(m.seat));
    const old = noteOf(m.code, m.seat);
    if (old) old.replaceWith(el); else notes.append(el);
    notes.hidden = false;
  }
  function unnote(code, seat){
    const el = noteOf(code, seat);
    if (el) el.remove();
    notes.hidden = notes.children.length === 0;
  }
  notes.addEventListener("click", (e) => {
    const b = e.target.closest('[data-x="unleash"]'), n = b && b.closest("[data-key]");
    if (n) on.unleash(n.getAttribute("data-code"), Number(n.getAttribute("data-seat")));
  });

  hide();
  notes.hidden = true;
  return { choice: show("choice"), pay: show("pay"), notice: show("notice"), hide, note, unnote };
}

export { createPortalView };
