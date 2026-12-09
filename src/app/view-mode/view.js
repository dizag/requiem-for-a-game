// src/app/view-mode/view.js — desktop mode Task 7: the view toggle buttons'
// DOM side. Every [data-view-toggle] button (index.html: #viewBtn, an icon beside
// the Settings button, and one in the lobby panel's template) shows the other view's name
// (t("view.desktop") while mobile, t("view.mobile") while desktop) and hides
// in a phone's browser; a click on one calls onToggle(). hints: [[id, key, sel?]] —
// that button (or, with sel, the one under #id that matches sel: a bar cloned
// from a template) gets data-hotkey = t(key) once (the CSS shows it in desktop
// view only). The node must be in the page by then.
const LABEL = { mobile: "view.desktop", desktop: "view.mobile" };
// owner 2026-12-09: the game's switch is an icon beside Settings (data-view-icon):
// its name goes to the tooltip and the screen reader, the picture stays
const NAME = {
  true:  (b, text) => { b.title = text; b.setAttribute("aria-label", text); },
  false: (b, text) => { b.textContent = text; },
};
const SEL = "[data-view-toggle]";

export function createViewToggle(doc, { t, onToggle, hints = [] }){
  const find = (id, sel) => {
    const el = doc.getElementById(id);
    return el && sel ? el.querySelector(sel) : el;
  };
  for (const [id, key, sel] of hints){
    const el = find(id, sel);
    if (el) el.dataset.hotkey = t(key);
  }
  doc.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest(SEL) : null;
    if (b) onToggle();
  });
  let last = null;
  // s: {view, canToggle}; none = the last again (a lobby panel drawn anew)
  function paint(s){
    last = s || last;
    if (!last) return;
    for (const b of doc.querySelectorAll(SEL)){
      NAME["viewIcon" in b.dataset](b, t(LABEL[last.view]));
      b.hidden = !last.canToggle;
    }
  }
  return { paint };
}
