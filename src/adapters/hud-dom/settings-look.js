// src/adapters/hud-dom/settings-look.js — the Settings panel's look buttons
// (owner 2026-12-14): one clone of index.html's button template per look of
// LOOK_CHOICE.order; a click on another look picks it (the page opens again
// in it), paint() marks the one drawn now. One of the panel's extra row sets.
//   createLookRows({host, tpl, t, names, current, pick}) -> {paint()}
export function createLookRows({ host, tpl, t, names, current, pick }){
  const rows = names.map((name) => {
    const b = tpl.content.firstElementChild.cloneNode(true);
    b.textContent = t("settings.look." + name);
    b.addEventListener("click", () => { if (name !== current) pick(name); });
    host.append(b);
    return { name, b };
  });
  return { paint(){ for (const r of rows) r.b.setAttribute("aria-pressed", String(r.name === current)); } };
}
