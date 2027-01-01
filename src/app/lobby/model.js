// src/app/lobby/model.js — the lobby's state and what it shows, as plain
// data (task 6: model / commands / view). No DOM, no timers. The view draws
// rowsOf(state); the commands change the state through the store.
//
// Owner 2026-11-28: one button, PLAY — your maze on the world map (the
// session opener's play({kind:"maze"})). Rows (top to bottom): the error
// lines (a refusal, then "no rooms"), then PLAY. The relay's list still
// refreshes (main.js onRooms reads it for the alert bar) but adds no rows.
// The words come from the text port (t).
import { t } from "../../lang/index.js";

// ---- state ----

/** The lobby's state. err is a lang key ("" = none). */
function initial(){
  return { open: false, err: "", refused: "", refusedArgs: null, owned: false, loading: null, stats: null };
}

/** Pure updates: (state, ...args) -> new state. The store applies them by name. */
const update = {
  open: (S, v) => ({ ...S, open: !!v }),
  // the relay's list only clears or sets the error; no rows come from it
  rooms: (S, list) => ({ ...S, err: list ? "" : "lobby.noRooms" }),
  refused: (S, key, args) => ({ ...S, refused: key || "", refusedArgs: args }),
  owned: (S, v) => ({ ...S, owned: !!v }),
  // the 3D models still coming ({done, all, mb}), or null: PLAY waits for them (owner 2026-12-12)
  loading: (S, v) => ({ ...S, loading: v || null }),
  // the numbers under PLAY ({counts, lag}), or null: no answer (stats.js)
  stats: (S, v) => ({ ...S, stats: v || null }),
};

/** A tiny store: get, apply(name, ...args) by the update table, subscribe. */
function createStore(S0){
  let S = S0 || initial();
  const subs = [];
  return {
    get: () => S,
    apply(name, ...args){ S = update[name](S, ...args); for (const f of subs) f(S); return S; },
    subscribe(f){ subs.push(f); },
  };
}

// ---- what the view draws ----

/** A row that is itself the button. */
function pickRow(kind, x, label, info){
  return { kind, label, info, mine: true, actions: [{ x, text: label, alt: false }] };
}

/** PLAY: your maze on the world map; it says won once the tab owns it. */
function enterRow(S){
  if (S.loading) return { kind: "wait", label: t("lobby.loading", S.loading), info: t("lobby.enterSub"), actions: [] };
  return pickRow("maze", "maze", t("lobby.enter"), S.owned ? t("conquest.won") : t("lobby.enterSub"));
}

function errorRow(text){ return { kind: "error", label: text, info: "", actions: [] }; }

/**
 * The list the view draws, top to bottom, as plain data: the error rows,
 * then PLAY (the one non-error row).
 * @returns {Array<{kind:string, label:string, info:string, mine?:boolean,
 *   actions:Array<{x:string, text:string, alt:boolean}>}>}
 */
function rowsOf(S){
  // a lang key (or a status line the net already translated: t() returns it)
  const errors = [S.refused && t(S.refused, S.refusedArgs), S.err && t(S.err)].filter(Boolean).map(errorRow);
  return [...errors, enterRow(S)];
}

/** The panel's fixed texts: the title (id · nick), the nick field. */
function panelOf(id, nick){
  return { title: t("lobby.title", { id }) + (nick ? " · " + nick : ""),
           hint: t("lobby.nickHint", { id }), nick: nick || "" };
}

export { initial, update, createStore, rowsOf, panelOf };
