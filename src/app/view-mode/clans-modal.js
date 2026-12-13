// src/app/view-mode/clans-modal.js — the clans page in a window over the game
// (owner 2026-12-13: "clans open in a modal here in the game"). The markup is
// index.html's <template> (a native <dialog> with an <iframe>); this clones it
// once, fills [data-t] from t(), and loads the clans page into the frame on the
// first open only (it keeps its socket and state while closed, so a second open
// is instant). The game keeps running under it. Esc: the dialog's own cancel when
// the focus is outside the frame; inside the frame (a same-origin page) a keydown
// listener on its window closes it.
//   src: the clans page's address (main.js CLANS_PAGE)
export function createClansModal({ doc, tpl, t, src }){
  const dlg = doc.getElementById(tpl).content.firstElementChild.cloneNode(true);
  for (const n of dlg.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  for (const n of dlg.querySelectorAll("[data-t-title]")) n.title = t(n.getAttribute("data-t-title"));
  doc.body.append(dlg);
  const frame = dlg.querySelector("iframe");
  const isOpen = () => dlg.open === true;
  const close = () => { if (isOpen()) dlg.close(); };
  const ESC = { Escape: close };
  const onFrameKey = (e) => { const f = ESC[e.key]; if (f) { e.preventDefault(); f(); } };
  frame.addEventListener("load", () => {
    try { frame.contentWindow.addEventListener("keydown", onFrameKey); } catch (e){}   // same origin only
  });
  const LOAD = { true: () => {}, false: () => { frame.src = src; } };
  const open = () => {
    if (isOpen()) return;
    LOAD[!!frame.getAttribute("src")]();
    dlg.showModal();
    frame.focus();
  };
  const ACT = { close };
  dlg.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    const f = b && ACT[b.getAttribute("data-act")];
    if (f) f();
  });
  return { open, isOpen, close };
}
