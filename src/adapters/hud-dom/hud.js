// src/adapters/hud-dom/hud.js — the HUD port over the DOM (B0 T14): a small
// overlay drawn above the canvas, no top bar. It shows the score, the dots
// eaten in %, the conquest attempt / cool countdown (and THE MAZE IS YOURS
// when the relay says this tab owns its maze) and the net status line.
// It reads only the View (src/core/view.js typedefs) and the HudInfo; no
// core import. Text is written with textContent only (no HTML from the wire).

/** @type {import("../../ports/hud.js").CreateHud} */
function createHud(root){
  const doc = root.ownerDocument;
  const box = doc.createElement("div");
  box.className = "hud";
  const line1 = doc.createElement("div"), line2 = doc.createElement("div");
  const line3 = doc.createElement("div");
  line1.className = "hud-score"; line2.className = "hud-cq"; line3.className = "hud-net";
  box.append(line1, line2, line3);
  root.appendChild(box);
  const last = ["", "", ""];
  const put = (el, i, t) => { if (last[i] !== t){ last[i] = t; el.textContent = t; } };

  function update(v, info){
    const me = v.heroes[v.me] || v.heroes[0];
    const pct = v.dots0 > 0 ? Math.round(100 * (1 - v.dots.length / v.dots0)) : 0;
    put(line1, 0, "SCORE " + (me ? me.score : 0) + " · DOTS " + pct + "%");
    let cq = "";
    if (v.conquest){
      const t = v.plugins && v.plugins.towers && v.plugins.towers.towers;
      const tw = t ? " · TOWERS " + t.filter((x) => x.taken).length + "/" + t.length : "";
      cq = v.state === "cool"
        ? "ATTEMPT " + v.conquest.attempt + " FAILED · retry in " + v.conquest.secsLeft + " s"
        : "ATTEMPT " + v.conquest.attempt + tw;
    }
    if (info && info.owned) cq = "THE MAZE IS YOURS" + (cq ? " · " + cq : "");
    put(line2, 1, cq);
    put(line3, 2, (info && info.net) || "");
    line2.hidden = !cq;
  }
  function dispose(){ box.remove(); }
  return { update, dispose };
}

export { createHud };
