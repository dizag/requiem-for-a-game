"use strict";
/* pac-conquest-view.js — THE ONE VIEW of the conquest mode (phase A).
   The renderer (today the 2D canvas, later Three.js) draws the conquest
   HUD and overlays ONLY from the plain object conquestView() returns; it
   never reads NET or the core's w.cq itself. This is the port: a new
   renderer reads the same fields. In classic the view is null and nothing
   conquest-related is drawn.
   Loads after pac-net.js (netConquestInfo) and before pac-render.js. */

const CQ_TPS = 1000 / CORE.TICK_MS;            // ticks per second (20)

/* conquestView(w) -> null (classic / no world) or
   { state,            "ready" | "play" | "cool" | "win" (w.state)
     towers, towersN,  towers taken / all towers (4)
     dotsPct,          dots eaten, 0..100 (integer)
     attempt,          1, 2, ...
     secsLeft,         cool only: ceil((coolUntil - tick) / 20), else 0
     won,              the maze is conquered (w.conquered) or already owned
     owned,            the relay says this tab owns its maze (per CID; it
                       survives the room — spec §3.6, final review I1)
     refused,          the relay's refusal reason ("" = none)
     hud,              "TOWERS n/4 · DOTS p% · ATTEMPT k" (owned: prefixed
                       "THE MAZE IS YOURS · ")
     overlay,          central banner text ("" = none)
     overlaySub }      second banner line ("" = none) */
function conquestView(w){
  if (!w || !w.cq) return null;
  const cq = w.cq;
  const info = (typeof netConquestInfo === "function") ? netConquestInfo() : {};
  const towersN = cq.towers.length;
  const towers = cq.towers.filter(t => t.taken).length;
  const dotsPct = w.dots0
    ? Math.round((w.dots0 - w.dots.size) / w.dots0 * 100) : 100;
  const secsLeft = (w.state === "cool" && cq.coolUntil >= 0)
    ? Math.max(0, Math.ceil((cq.coolUntil - w.tick) / CQ_TPS)) : 0;
  const owned = !!info.owned;
  const v = { state: w.state, towers, towersN, dotsPct,
              attempt: cq.attempt, secsLeft, won: !!w.conquered || owned, owned,
              refused: info.refused || "", overlay: "", overlaySub: "" };
  v.hud = (owned ? "THE MAZE IS YOURS · " : "") +
          "TOWERS " + towers + "/" + towersN + " · DOTS " + dotsPct +
          "% · ATTEMPT " + cq.attempt;
  if (w.state === "cool")
    v.overlay = "ATTEMPT FAILED — retry in " + secsLeft + " s";
  else if (w.state === "win" && v.won){
    v.overlay = "THE MAZE IS YOURS";
    v.overlaySub = "button / Space = menu";
  }
  else if (w.state === "ready" && cq.attempt > 1){
    v.overlay = "ATTEMPT " + cq.attempt;
    v.overlaySub = "Press BUTTON or Space to start";
  }
  return v;
}

/* conquestLobby() -> { inMyRoom, refused, owned } — the menu's side of the port
   (it needs this even before a conquest world exists, e.g. on a refusal).
     inMyRoom  this tab's net is its own MY MAZE room (only MY MAZE opens a
               conquest net)
     refused   the relay's refusal reason ("" = none), e.g. PRIVATE MAZE
     owned     this tab's maze is conquered (kept per CID, even with no net)
   The menu reads these instead of NET or netConquestInfo(). */
function conquestLobby(){
  const info = (typeof netConquestInfo === "function") ? netConquestInfo() : {};
  return { inMyRoom: info.mode === "conquest", refused: info.refused || "",
           owned: !!info.owned };
}
