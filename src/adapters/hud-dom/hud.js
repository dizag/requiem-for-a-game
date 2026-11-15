// src/adapters/hud-dom/hud.js — the HUD port over the DOM (B0 T14): a small
// overlay drawn above the canvas, no top bar. It shows the score, the dots
// eaten in %, the conquest attempt / cool countdown (and THE MAZE IS YOURS
// when the relay says this tab owns its maze) and the net status line.
// It reads only the View (src/core/view.js typedefs) and the HudInfo; no
// core import. Its words come from the text port (t). Text is written with
// textContent only (no HTML from the wire).
import { t } from "../../lang/index.js";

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
  const put = (el, i, s) => { if (last[i] !== s){ last[i] = s; el.textContent = s; } };

  function update(v, info){
    const me = v.heroes[v.me] || v.heroes[0];
    const pct = v.dots0 > 0 ? Math.round(100 * (1 - v.dots.length / v.dots0)) : 0;
    put(line1, 0, t("hud.score", { score: me ? me.score : 0, pct }));
    let cq = "";
    if (v.conquest){
      const tws = v.plugins && v.plugins.towers && v.plugins.towers.towers;
      const tw = tws ? " · " + t("hud.towers", { k: tws.filter((x) => x.taken).length, n: tws.length }) : "";
      cq = v.state === "cool"
        ? t("hud.attemptFailed", { n: v.conquest.attempt, s: v.conquest.secsLeft })
        : t("attempt.n", { n: v.conquest.attempt }) + tw;
    }
    if (info && info.owned) cq = t("conquest.won") + (cq ? " · " + cq : "");
    put(line2, 1, cq);
    put(line3, 2, (info && info.net) || "");
    line2.hidden = !cq;
  }
  function dispose(){ box.remove(); }
  return { update, dispose };
}

export { createHud };
