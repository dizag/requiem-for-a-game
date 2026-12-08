// src/adapters/hud-dom/hud.js — the HUD port over the DOM (B0 T14): a small
// overlay drawn above the canvas, no top bar. It shows the score, the dots
// eaten in %, the conquest attempt / cool countdown (and THE MAZE IS YOURS
// when the relay says this tab owns its maze) and the net status line.
// It reads only the View (src/core/view.js typedefs) and the HudInfo; no
// core import. Its words come from the text port (t). Text is written with
// textContent only (no HTML from the wire).
//
// Siege Task 19 (spec §7.3): the siege bar (a first line, owned maze only)
// from HudInfo.siege (the loop's copy of w.layerState.siege: flags, eaten,
// need): an attacker reads DOTS n/need · TOWERS k/n (n = the map's towers), the owner (seated or
// the commander outside) ATTACKERS n · FLAGS (who holds each tower), a
// plain watcher the same without YOU. And the alert bar (createAlertBar):
// YOUR MAZE IS UNDER ATTACK, blinking, MAP / ALERT / WATCH, on every screen,
// with a short WebAudio beep once the page had a user gesture.
//
// Artifacts Task 11: the pack strip and the hearts (pack.js, #pack / #hp in
// the page); the HUD is an input too (src/ports/input.js): onIntent(f) sets
// the one handler, {k:"next"} on a tap on the strip; dispose drops it. opts {sprites, art}: the skin's drawings and colours.
// The package I carry (carry.js, #carry): a still icon by the hearts; opts.parcel its colours.
import { t } from "../../lang/index.js";
import { createPackHud } from "./pack.js";
import { createCarryHud } from "./carry.js";

/**
 * Who the bar is for: the commander or my seat = the owner seat -> owner;
 * a seat that may act (info.cmd) -> attacker; anyone else -> watch.
 * @returns {"owner"|"attacker"|"watch"}
 */
function siegeRole(v, info){
  if (info && info.commander) return "owner";
  if (info && info.cmd) return v.conquest && v.me === v.conquest.ownerSeat ? "owner" : "attacker";
  return "watch";
}

/**
 * The siege bar's text, "" when there is no siege (not owned, no layer).
 * @param {Object} v  the View (heroes, me, mode, conquest.ownerSeat)
 * @param {{flags:number[], eaten:number[], need:number}|null} s
 * @param {"owner"|"attacker"|"watch"} role
 */
function siegeBar(v, s, role){
  if (!s || !v || v.mode !== "owned" || !v.conquest) return "";
  const own = v.conquest.ownerSeat;
  if (role === "attacker"){
    const towers = t("siege.towers", { k: s.flags.filter((f) => f === v.me).length, n: s.flags.length });
    // siege.needPct 0 (owner 2026-12-06): the flags alone, no dots line
    return s.need > 0 ? t("siege.dots", { n: s.eaten[v.me] | 0, need: s.need }) + " · " + towers : towers;
  }
  const n = v.heroes.filter((h, i) => i !== own && h.alive).length;
  const who = s.flags.map((f) => f < 0 ? t("siege.flagNone")
    : f === own && role === "owner" ? t("siege.flagYou") : t("siege.flagSeat", { n: f + 1 }));
  return t("siege.attackers", { n }) + " · " + t("siege.flags", { list: who.join(" ") });
}

/**
 * The alert bar (spec §7.3): fixed at the top of the page, over the lobby
 * too, cloned from <template id="alertBarTpl">. show(code, n) / hide();
 * MAP calls o.onMap(code) (the bar stays), ALERT o.onJump(), WATCH
 * o.onWatch(code) (the bar goes). ALERT has data-off while o.hasAlert() is
 * false; refresh() repaints that (the attack book changed). The beep needs
 * a user gesture first (browser rules): the first pointerdown / keydown
 * unlocks it; before that show() is silent.
 * @param {Document} doc
 * @param {{onMap:function(string), onWatch:function(string), onJump:function(), hasAlert:function():boolean}} o
 */
function createAlertBar(doc, o){
  const win = doc.defaultView;
  const bar = doc.getElementById("alertBarTpl").content.firstElementChild.cloneNode(true);
  const txt = bar.querySelector("[data-alert-text]");
  for (const e of bar.querySelectorAll("[data-t]")) e.textContent = t(e.dataset.t);
  const btns = bar.querySelectorAll("button[data-x]");
  const jumpBtn = [...btns].find((b) => b.dataset.x === "jump");
  doc.body.appendChild(bar);
  const refresh = () => jumpBtn.toggleAttribute("data-off", !o.hasAlert());
  refresh();
  let code = "", gesture = false, ac = null;
  const unlock = () => { gesture = true; };
  win.addEventListener("pointerdown", unlock, true);
  win.addEventListener("keydown", unlock, true);
  function beep(){
    if (!gesture) return;
    try {
      const AC = win.AudioContext || win.webkitAudioContext;
      if (!AC) return;
      ac = ac || new AC();
      const os = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime;
      os.frequency.value = 880; os.type = "square";
      g.gain.setValueAtTime(0.08, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.25);
      os.connect(g); g.connect(ac.destination);
      os.start(t0); os.stop(t0 + 0.26);
    } catch (e){}
  }
  const CLICK = {
    map(){ if (code) o.onMap(code); },
    jump(){ o.onJump(); },
    watch(){ const c = code; hide(); if (c) o.onWatch(c); },
  };
  for (const b of btns) b.addEventListener("click", () => CLICK[b.dataset.x]());
  function show(c, n){
    const fresh = bar.hidden || c !== code;
    code = c;
    txt.textContent = t("siege.underAttack") + (n > 0 ? " · " + t("siege.attackers", { n }) : "");
    bar.hidden = false;
    refresh();
    if (fresh) beep();
  }
  function hide(){ code = ""; bar.hidden = true; }
  return { show, hide, refresh, code: () => code, isShown: () => !bar.hidden,
           dispose(){ bar.remove(); win.removeEventListener("pointerdown", unlock, true);
                      win.removeEventListener("keydown", unlock, true); } };
}

/** @type {import("../../ports/hud.js").CreateHud} */
function createHud(root, opts = {}){
  const doc = root.ownerDocument;
  const box = doc.createElement("div");
  box.className = "hud";
  const line1 = doc.createElement("div"), line2 = doc.createElement("div");
  const line3 = doc.createElement("div"), line0 = doc.createElement("div");
  line1.className = "hud-score"; line2.className = "hud-cq"; line3.className = "hud-net";
  line0.className = "hud-siege"; line0.hidden = true;
  box.append(line0, line1, line2, line3);
  // owner 2026-12-08: opts.tail (the tempo line) goes under these lines, off the minimap's corner
  if (opts.tail) box.append(opts.tail);
  root.appendChild(box);
  const last = ["", "", "", ""];
  const put = (el, i, s) => { if (last[i] !== s){ last[i] = s; el.textContent = s; } };
  const pack = createPackHud(doc, opts);
  const carry = createCarryHud(doc, opts.parcel);

  function update(v, info){
    const me = v.heroes[v.me] || v.heroes[0];
    const pct = v.dots0 > 0 ? Math.round(100 * (1 - v.dots.length / v.dots0)) : 0;
    // a watcher (no hero of its own) sees whom it follows and how to switch
    const who = Number.isInteger(v.watching) ? t("hud.watching", { n: v.watching + 1 }) + " · " : "";
    put(line1, 0, who + t("hud.score", { score: me ? me.score : 0, pct }));
    pack.update((v.plugins && v.plugins.artifacts) || null);
    carry.update(v);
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
    const sb = siegeBar(v, info && info.siege, siegeRole(v, info));
    put(line0, 3, sb);
    line0.hidden = !sb;
  }
  function dispose(){ box.remove(); pack.dispose(); }
  return { update, dispose, onIntent: pack.onIntent };
}

export { createHud, createAlertBar, siegeBar, siegeRole };
