// src/adapters/hud-dom/admin-link.js — owner 2026-12-21: the owner's admin
// icon beside the Settings button (index.html #adminLink, a link to
// admin.html, hidden by default). Its name comes from the lang file: the
// [data-t] text inside it (read aloud, not shown) and the tooltip. show(on)
// shows it only for on === true (the relay's auth "ok" with admin:true);
// anything else hides it. No element: nothing happens.
//   createAdminLink({el, t}) -> {show(on)}
const NONE = { show(){} };

export function createAdminLink({ el, t }){
  if (!el) return NONE;
  for (const n of el.querySelectorAll("[data-t]")){
    const text = t(n.getAttribute("data-t"));
    n.textContent = text;
    el.title = text;
  }
  return { show: (on) => { el.hidden = on !== true; } };
}
