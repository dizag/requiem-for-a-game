// src/app/view-mode/exit-confirm.js — desktop mode Task 6: the "Leave the game?"
// dialog. The markup is index.html's <template> (a native <dialog>); this clones
// it once, fills [data-t] from t(), and opens it with showModal(). Native modal
// = top layer, inert page, focus on STAY (autofocus), Esc closes it.
// One Esc press while it is open: the desktop keys sleep (main.js keysOn() is
// false while isOpen()), so escChain never sees it and the browser's own
// cancel closes the dialog. close() only acts on an open dialog and ask() only
// on a closed one, so the pair can never close-then-reopen.
// A button click: [data-act] "yes" -> onYes(), any -> closed.
export function createExitConfirm({ doc, tpl, t, onYes }){
  const dlg = doc.getElementById(tpl).content.firstElementChild.cloneNode(true);
  for (const n of dlg.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  doc.body.append(dlg);
  const isOpen = () => dlg.open === true;
  const close = () => { if (isOpen()) dlg.close(); };
  const ask = () => { if (!isOpen()) dlg.showModal(); };
  const ACT = { yes: () => { close(); onYes(); }, no: close };
  dlg.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    const f = b && ACT[b.getAttribute("data-act")];
    if (f) f();
  });
  return { ask, isOpen, close };
}
