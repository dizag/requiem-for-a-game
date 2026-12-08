// src/adapters/hud-dom/settings-keys.js — the Settings panel's key rows: one
// clone of index.html's row template per action, one button per key slot.
// A click on a slot waits for a key (key-capture.js says what a press
// means: bind it, clear the slot, cancel, or skip a modifier); the key goes
// to the settings store. paint(bindings, conflicts) shows the store's state,
// a key bound twice marked.
//   createKeyRows({host, tpl, actions, t, store, label(key)})
//   -> {paint(bindings, conflicts), onKey(e) -> the act when it took the key
//   ("bind" | "clear" | "cancel" | "skip"), else null; cancel(), waiting()}
import { captureOf } from "./key-capture.js";

export function createKeyRows({ host, tpl, actions, t, store, label }){
  let wait = null;   // {action, slot} while a slot waits for a key
  let last = { bindings: null, conflicts: new Set() };
  const slots = [];
  for (const action of actions){
    const row = tpl.content.firstElementChild.cloneNode(true);
    row.querySelector("[data-name]").textContent = t("settings.action." + action);
    for (const btn of row.querySelectorAll("[data-slot]")){
      const slot = Number(btn.getAttribute("data-slot"));
      btn.addEventListener("click", () => { wait = { action, slot }; repaint(); });
      slots.push({ action, slot, btn });
    }
    host.append(row);
  }
  const waitingOn = (s) => wait !== null && wait.action === s.action && wait.slot === s.slot;
  function repaint(){
    const { bindings, conflicts } = last;
    if (!bindings) return;
    for (const s of slots){
      const key = bindings[s.action][s.slot] || "";
      s.btn.textContent = waitingOn(s) ? t("settings.press") : label(key);
      s.btn.classList.toggle("waiting", waitingOn(s));
      s.btn.classList.toggle("conflict", key !== "" && conflicts.has(key));
    }
  }
  const ACT = {
    cancel: () => { wait = null; },
    clear: (w) => { wait = null; store.rebind(w.action, w.slot, ""); },
    bind: (w, key) => { wait = null; store.rebind(w.action, w.slot, key); },
    skip: () => {},
  };
  return {
    paint(bindings, conflicts){ last = { bindings, conflicts }; repaint(); },
    onKey(e){
      if (wait === null) return null;
      const { act, key } = captureOf(e);
      e.preventDefault();
      e.stopPropagation();
      const w = wait;
      ACT[act](w, key);
      repaint();
      return act;
    },
    cancel(){ wait = null; repaint(); },
    waiting: () => wait !== null,
  };
}
