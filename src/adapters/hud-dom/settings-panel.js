// src/adapters/hud-dom/settings-panel.js — the Settings panel (a native
// <dialog>: top layer, focus inside, Esc closes it). The markup is
// index.html's templates; this clones them, fills [data-t] from t(), builds
// the volume rows and the key rows, and repaints them from the settings
// store on every change. The key rows show only in the desktop view (CSS:
// the mobile view has no keyboard play to rebind).
//   createSettingsPanel({doc, button, t, store, actions, groups, label,
//   tpl: {panel, volume, key}, extras}) -> {open(), close(), toggle(), isOpen()}
// extras (owner 2026-12-13): more row sets, each make(dlg) -> {paint()}, painted
// with the rest (the map lens rows, settings-lens.js), so a new set needs no change here.
import { createVolumeRows } from "./settings-volumes.js";
import { createKeyRows } from "./settings-keys.js";

export function createSettingsPanel({ doc, button, t, store, actions, groups, label, tpl, extras = [] }){
  const tplOf = (id) => doc.getElementById(id);
  const dlg = tplOf(tpl.panel).content.firstElementChild.cloneNode(true);
  for (const n of dlg.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  const volumes = createVolumeRows({ host: dlg.querySelector('[data-rows="volume"]'), tpl: tplOf(tpl.volume),
    groups, t, store });
  const keys = createKeyRows({ host: dlg.querySelector('[data-rows="keys"]'), tpl: tplOf(tpl.key),
    actions, t, store, label: (k) => label(k, t) });
  const conflictNote = dlg.querySelector("[data-conflict]");
  const more = extras.map((make) => make(dlg));
  doc.body.append(dlg);

  const paint = () => {
    const conflicts = store.conflicts();
    volumes.paint(store.volumes());
    keys.paint(store.bindings(), conflicts);
    conflictNote.hidden = conflicts.size === 0;
    for (const m of more) m.paint();
  };
  const isOpen = () => dlg.open === true;
  const open = () => { if (!isOpen()){ paint(); dlg.showModal(); } };
  const close = () => { if (isOpen()){ keys.cancel(); dlg.close(); } };
  const ACT = { close, resetKeys: () => store.resetKeys(), resetVolumes: () => store.resetVolumes() };

  // a slot waiting for a key takes every key first (Esc included: it cancels the wait, not the
  // panel — the browser still sends the dialog its cancel after that Esc, so that one is eaten)
  let eatCancel = false;
  dlg.addEventListener("keydown", (e) => {
    const act = keys.onKey(e);
    eatCancel = act === "cancel";
    if (act !== null) dlg.focus();
  }, true);
  dlg.addEventListener("cancel", (e) => { if (eatCancel) e.preventDefault(); eatCancel = false; });
  dlg.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    const act = b && b.getAttribute("data-act");
    if (act && Object.hasOwn(ACT, act)) ACT[act]();
  });
  dlg.addEventListener("close", () => keys.cancel());
  store.subscribe(paint);
  if (button){
    const text = t("settings.title");
    button.title = text;
    button.setAttribute("aria-label", text);
    button.addEventListener("click", () => (isOpen() ? close() : open()));
  }
  return { open, close, toggle: () => (isOpen() ? close() : open()), isOpen };
}
