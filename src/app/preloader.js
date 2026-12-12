// src/app/preloader.js — the start screen (owner 2026-12-12): while the game downloads, it says what is
// coming, one line per thing (the game code, then each 3D model by name: how many of how many, MB so far),
// and a bar. The markup is index.html's #preload and #preloadItemTpl; this only fills them.
// draw(state): model-loads.js's {done, all, items:[{name, done, all, mb}]}; hide(): it fades away.
// owner 2026-12-12 (on a phone it stayed up): never for ever — a PLAY NOW button after o.skipAfterMs, and
// after o.giveUpMs it lets go by itself; released() then says so and onRelease(f) hears it once.
// o.timer: {set, clear} (setTimeout / clearTimeout; a test gives its own).

function fill(el, t, item) {
  el.querySelector(".name").textContent = t(item.name);
  el.querySelector(".amount").textContent = item.amount;
  el.classList.toggle("done", item.ready);
  return el;
}

const WALL = { set: (f, ms) => setTimeout(f, ms), clear: (id) => clearTimeout(id) };

export function createPreloader(root, t, o = {}) {
  const doc = root.ownerDocument, list = root.querySelector(".preload-list"), bar = root.querySelector(".preload-bar i");
  const row = () => doc.getElementById("preloadItemTpl").content.firstElementChild.cloneNode(true);
  for (const n of root.querySelectorAll("[data-t]")) n.textContent = t(n.getAttribute("data-t"));
  const code = { name: "load.code", amount: "✓", ready: true };   // by now the code is in: this runs in it
  const timer = o.timer ?? WALL, skip = root.querySelector(".preload-skip"), subs = [];
  let free = false, gone = false;
  const release = () => { if (free) return; free = true; subs.splice(0).forEach((f) => f()); };
  const timers = [];
  if (skip && o.skipAfterMs > 0) timers.push(timer.set(() => { if (!gone) skip.hidden = false; }, o.skipAfterMs));
  if (o.giveUpMs > 0) timers.push(timer.set(release, o.giveUpMs));
  if (skip) skip.addEventListener("click", release);
  return {
    released: () => free,
    onRelease(f) { if (free) f(); else subs.push(f); },
    draw({ done, all, items }) {
      const lines = [code, ...items.map((i) => ({ name: i.name, ready: i.done === i.all,
                                                 amount: t("load.amount", { done: i.done, all: i.all, mb: i.mb }) }))];
      list.replaceChildren(...lines.map((i) => fill(row(), t, i)));
      bar.style.width = (all ? Math.round((100 * done) / all) : 100) + "%";
    },
    hide() { gone = true; timers.forEach((id) => timer.clear(id)); root.classList.add("gone"); root.setAttribute("aria-busy", "false"); },
  };
}
