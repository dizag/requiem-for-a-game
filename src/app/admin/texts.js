// src/app/admin/texts.js — the admin page's text filler, shared by the page
// view (view.js) and the Players tab's view (players/view.js): every
// [data-t] gets its text key's text (through the lang port t), every
// [data-t-placeholder] its placeholder. Only textContent / a property.
import { t } from "../../lang/index.js";

// fill every [data-t] / [data-t-placeholder] under (and on) root
function texts(root){
  const all = (sel) => [...(root.matches && root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)];
  for (const el of all("[data-t]")) el.textContent = t(el.getAttribute("data-t"));
  for (const el of all("[data-t-placeholder]")) el.placeholder = t(el.getAttribute("data-t-placeholder"));
}

export { texts };
