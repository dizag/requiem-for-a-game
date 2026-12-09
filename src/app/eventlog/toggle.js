// src/app/eventlog/toggle.js — the log's icon (index.html #eventLogBtn).
// Owner 2026-12-09: a click opens the log (its lines stay), another closes
// it (new lines show a few seconds and fade). It starts closed; aria-pressed
// is the state, and the CSS shows the open or the closed icon from it.
//   button: the icon; o.label: its tooltip text; o.onChange(open): told each click.
// Answers {open()}: whether the player has the log open.
export function createLogToggle(button, { label = "", onChange = () => {} } = {}){
  let on = false;
  const paint = () => button.setAttribute("aria-pressed", String(on));
  if (label){ button.title = label; button.setAttribute("aria-label", label); }
  button.addEventListener("click", () => { on = !on; paint(); onChange(on); });
  paint();
  return { open: () => on };
}
