// src/adapters/hud-dom/settings-lens.js — the Settings panel's map lens
// rows (owner 2026-12-13): one clone of index.html's row template per
// effect, a checkbox that writes to the lens store; paint() shows the store.
// It is one of the panel's extra row sets (settings-panel.js `extras`).
//   createLensRows({host, tpl, t, store}) -> {paint()}
export function createLensRows({ host, tpl, t, store }){
  const rows = store.names.map((name) => {
    const row = tpl.content.firstElementChild.cloneNode(true);
    row.querySelector("[data-name]").textContent = t("settings.lens." + name);
    const box = row.querySelector("[data-on]");
    box.addEventListener("change", () => store.set(name, box.checked));
    host.append(row);
    return { name, box };
  });
  return { paint(){ for (const r of rows) r.box.checked = store.on(r.name); } };
}
