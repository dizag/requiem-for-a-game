// src/app/preloader.js — the start screen (owner 2026-12-12): while the game downloads, it says what is
// coming, one line per thing (the game code, then each 3D model by name: how many of how many, MB so far),
// and a bar. The markup is index.html's #preload and #preloadItemTpl; this only fills them.
// draw(state): model-loads.js's {done, all, items:[{name, done, all, mb}]}; hide(): it fades away.

function fill(el, t, item) {
  el.querySelector(".name").textContent = t(item.name);
  el.querySelector(".amount").textContent = item.amount;
  el.classList.toggle("done", item.ready);
  return el;
}

export function createPreloader(root, t) {
  const doc = root.ownerDocument, list = root.querySelector(".preload-list"), bar = root.querySelector(".preload-bar i");
  const row = () => doc.getElementById("preloadItemTpl").content.firstElementChild.cloneNode(true);
  for (const n of root.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  const code = { name: "load.code", amount: "✓", ready: true };   // by now the code is in: this runs in it
  return {
    draw({ done, all, items }) {
      const lines = [code, ...items.map((i) => ({ name: i.name, ready: i.done === i.all,
                                                 amount: t("load.amount", { done: i.done, all: i.all, mb: i.mb }) }))];
      list.replaceChildren(...lines.map((i) => fill(row(), t, i)));
      bar.style.width = (all ? Math.round((100 * done) / all) : 100) + "%";
    },
    hide() { root.classList.add("gone"); root.setAttribute("aria-busy", "false"); },
  };
}
