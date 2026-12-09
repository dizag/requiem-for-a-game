// src/app/eventlog/toggle.js — owner 2026-12-08: "an icon in the corner: a
// click shows the log, another hides it". The icon is index.html's
// #eventLogBtn; the hiding is CSS (.evlog.off), so the log keeps its own
// `hidden` (no lines) apart from the player's choice.
//   button: the icon; host: the log (#eventLog); o.label: its tooltip text;
//   o.onShow(): the log was turned on (its last lines come back).
// Answers {shown()}: whether the player wants the log seen.
export function createLogToggle(button, host, { label = "", onShow = () => {} } = {}){
  let on = true;
  const paint = () => {
    host.classList.toggle("off", !on);
    button.setAttribute("aria-pressed", String(on));
  };
  if (label){ button.title = label; button.setAttribute("aria-label", label); }
  button.addEventListener("click", () => { on = !on; paint(); if (on) onShow(); });
  paint();
  return { shown: () => on };
}
