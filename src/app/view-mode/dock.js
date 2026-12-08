// src/app/view-mode/dock.js — desktop mode Task 7: one existing node that sits
// elsewhere in the desktop view (main.js: the event log, from the canvas box to
// the side column after #cmd). desktop() moves it to spot {parent, before};
// mobile() back where it was at creation. Moved, never rebuilt (moveBefore keeps
// its state where the browser has it, else insertBefore).
export function createDock(node, spot){
  const home = { parent: node.parentNode, before: node.nextSibling };
  function put(p){
    if (node.parentNode === p.parent && node.nextSibling === p.before) return;
    if (p.parent.moveBefore){
      try { p.parent.moveBefore(node, p.before); return; } catch (e){ /* falls back below */ }
    }
    p.parent.insertBefore(node, p.before);
  }
  return { mobile: () => put(home), desktop: () => put(spot) };
}
