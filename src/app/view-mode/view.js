// src/app/view-mode/view.js — desktop mode Task 7: the view toggle buttons'
// DOM side. Every [data-view-toggle] button (index.html: #viewToggle in the game's
// row, one in the lobby panel's template) shows the other view's name
// (t("view.desktop") while mobile, t("view.mobile") while desktop) and hides
// without a mouse; a click on one calls onToggle(). hints: [[id, key]] — that
// button gets data-hotkey = t(key) once (the CSS shows it in desktop view only).
const LABEL = { mobile: "view.desktop", desktop: "view.mobile" };
const SEL = "[data-view-toggle]";

export function createViewToggle(doc, { t, onToggle, hints = [] }){
  for (const [id, key] of hints){
    const el = doc.getElementById(id);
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
      b.textContent = t(LABEL[last.view]);
      b.hidden = !last.canToggle;
    }
  }
  return { paint };
}
