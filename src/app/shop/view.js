// src/app/shop/view.js — economy Task 14: the shop's only DOM code. The
// markup is index.html's templates: tpl-shop-btn (the SHOP button of a
// slot: the lobby panel, the HUD), tpl-shop (the window:
// [data-shop-bal] the balance, [data-shop-wares] the rows, [data-shop-err]
// a refusal) and tpl-shop-ware (one row: [data-shop-name], [data-shop-price],
// the BUY button). This clones them and fills text from the model's lang
// keys; [data-t] = a key filled with t(), [data-shop-x] = a command. owner
// 2026-12-13: the window sits in a modal (tpl-shop-modal, a native <dialog>
// over the game, like the clans one); Esc and a click on the dim outside
// close it; a greyed BUY does nothing.
//   on: {open(), close(), buy(item)}
import { t } from "../../lang/index.js";
import { setBusy } from "../wait/busy.js";

function createShopView(doc, on){
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);
  const fillT = (el) => {
    for (const n of [el, ...el.querySelectorAll("[data-t]")])
      if (n.getAttribute("data-t") !== null) n.textContent = t(n.getAttribute("data-t"));
    return el;
  };
  const part = (el, name) => el.querySelector("[" + name + "]");

  const win = fillT(clone("tpl-shop"));
  win.hidden = true;
  const dlg = clone("tpl-shop-modal");
  dlg.append(win);
  doc.body.append(dlg);
  dlg.addEventListener("cancel", (e) => { e.preventDefault(); on.close(); });
  dlg.addEventListener("click", (e) => { if (e.target === dlg) on.close(); });
  // the model's open flag -> the modal shown or not
  const SHOW = {
    true: () => { if (!dlg.open) dlg.showModal(); },
    false: () => { if (dlg.open) dlg.close(); },
  };
  // the window's commands, by their [data-shop-x]
  const ACT = {
    close: () => on.close(),
    buy: (b) => { if (!b.disabled) on.buy(b.getAttribute("data-item")); },
  };
  win.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-shop-x]") : null;
    const x = b && b.getAttribute("data-shop-x");
    if (x && Object.hasOwn(ACT, x)) ACT[x](b);
  });

  // a slot gets its SHOP button; pressing it opens the modal
  function mount(host){
    const btn = fillT(clone("tpl-shop-btn"));
    btn.addEventListener("click", () => on.open());
    host.append(btn);
  }

  function ware(w, busy){
    const el = fillT(clone("tpl-shop-ware"));
    part(el, "data-shop-name").textContent = t(w.name.key);
    part(el, "data-shop-price").textContent = t(w.price.key, w.price.args);
    const b = part(el, "data-shop-x");
    b.setAttribute("data-item", w.item);
    b.disabled = !w.can;
    setBusy(b, busy.includes(w.item));
    return el;
  }

  function render(p){
    win.hidden = !p.open;
    SHOW[!!p.open]();
    part(win, "data-shop-bal").textContent = t(p.balance.key, p.balance.args);
    part(win, "data-shop-wares").replaceChildren(...p.wares.map(w => ware(w, p.busy || [])));
    const err = part(win, "data-shop-err");
    err.hidden = !p.refused;
    err.textContent = p.refused ? t(p.refused) : "";
  }

  return { mount, render };
}

export { createShopView };
