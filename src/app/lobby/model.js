// src/app/lobby/model.js — the lobby's state and what it shows, as plain
// data (task 6: model / commands / view). No DOM, no timers. The view draws
// rowsOf(state); the commands change the state through the store.
//
// Rows (top to bottom): the error lines (a refusal, then "no rooms"), MY
// MAZE (the tab's private conquest maze), MY ROOM
// (open a private classic room, or the one this tab opened), then every
// other room. A room reads "live" (the relay runs it) or "open" (not started
// yet); its actions are JOIN (the first free seat, the relay decides) and
// WATCH. A room the relay marks join===false is stalled: no entry.
//
// Siege Task 19 (spec §7.3): the conquered mazes the relay lists ({code,
// kind:"owned", owner, attackers}) get their own row: code · owner label,
// UNDER ATTACK (n) or CONQUERED, and ATTACK (a plain join: the relay seats
// an attacker). A maze this tab owns (mineSet: the codes the relay said are
// mine) offers ENTER (my MY MAZE code: MY MAZE itself; another maze I took:
// a plain join, the relay gives the owner its seat back) and WATCH. Every
// entry into an owned maze carries mode "conquest" (relay-net otherwise dies
// on DIFFERENT RULES). The words come from the text port (t).
import { t } from "../../lang/index.js";
import { loadPlugins } from "../../core/plugins.js";
import { createMachine } from "../../core/machine/machine.js";

/**
 * What a /rooms row offers (pac-rooms.js roomRows): a room the relay marks
 * join===false is stalled (no entry). JOIN = the first free seat: an open
 * room with players < N, a live room only with a hole (a plain join on a
 * live room without one answers "full"). WATCH only on a live room: the
 * relay seats a watch request on a room that has not started.
 * @param {{state:string, players:number, N:number, join?:boolean, holes?:number[]}} r
 * @returns {{word:"live"|"open", join:boolean, watch:boolean, stalled:boolean, full:boolean}}
 */
function rowActions(r){
  const live = r.state === "тече";
  const word = live ? "live" : "open";
  if (r.join === false) return { word, join: false, watch: false, stalled: true, full: false };
  const join = live ? (r.holes && r.holes.length) > 0 : r.players < r.N;
  return { word, join, watch: live, stalled: false, full: !join && !live };
}

/**
 * An owned row (Task 19): what it reads and what it offers. x is the pick
 * kind the click sends (maze | join | watch).
 * @param {{code:string, owner?:string, attackers?:number}} r
 * @param {Set<string>} mine   the codes this tab owns
 * @param {string} home        this tab's MY MAZE code
 * @returns {{label:string, info:string, acts:Array<{x:string, text:string, alt:boolean}>}}
 */
function ownedRow(r, mine, home){
  const n = r.attackers | 0;
  const label = String(r.code) + (r.owner ? " · " + r.owner : "");
  const info = n > 0 ? t("lobby.underAttack", { n }) : t("lobby.conquered");
  const acts = mine && mine.has(r.code)
    ? [{ x: r.code === home ? "maze" : "join", text: t("lobby.enter"), alt: false },
       { x: "watch", text: t("lobby.watch"), alt: true }]
    : [{ x: "join", text: t("lobby.attack"), alt: false }];
  return { label, info, acts };
}

// ---- state ----

/** The lobby's state. err is a lang key ("" = none); mine is MY ROOM's code. */
function initial(){
  return { open: false, rooms: [], err: "", mine: "", refused: "", refusedArgs: null,
           owned: false, mineSet: new Set(), home: "" };
}

/** Pure updates: (state, ...args) -> new state. The store applies them by name. */
const update = {
  open: (S, v) => ({ ...S, open: !!v }),
  // a list from the relay replaces the rooms; none (null) keeps them and says so
  rooms: (S, list) => (list ? { ...S, rooms: list, err: "" } : { ...S, err: "lobby.noRooms" }),
  refused: (S, key, args) => ({ ...S, refused: key || "", refusedArgs: args }),
  owned: (S, v) => ({ ...S, owned: !!v }),
  // Task 19: the codes this tab owns and its MY MAZE code
  mine: (S, set, home) => ({ ...S, mineSet: new Set(set || []), home: home || "" }),
  myRoom: (S, code) => ({ ...S, mine: code || "" }),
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

const WORD = { live: "lobby.live", open: "lobby.open" };

/** A row that is itself the button (MY MAZE, MY ROOM new/done). The owner
 * took SOLO off the menu on 2026-11-28 (the offline game stays for tests). */
function pickRow(kind, x, label, info){
  return { kind, label, info, mine: true, actions: [{ x, text: label, alt: false }] };
}

/** A /rooms row: stalled (no actions) or room (JOIN / WATCH by rowActions). */
function roomRow(r, label){
  const a = rowActions(r);
  const info = r.players + "/" + r.N + " · " + t(WORD[a.word]) +
    (a.full ? " · " + t("lobby.full") : "") +
    (a.watch && !a.join ? " · " + t("lobby.watchOnly") : "");
  if (a.stalled) return { kind: "stalled", label, info: info + " · " + t("lobby.stalled"), actions: [] };
  // an open maze with towers (MY ROOM) is a conquest room: its mode goes along
  const md = r.mode ? { mode: r.mode } : {};
  const actions = [
    a.join && { x: "join", code: r.code, ...md, text: t("lobby.join"), alt: false },
    a.watch && { x: "watch", code: r.code, ...md, text: t("lobby.watch"), alt: true },
  ].filter(Boolean);
  return { kind: "room", label, info, actions };
}

/** A conquered maze's row (ownedRow), every button carrying mode conquest. */
function ownedRowOf(r, S){
  const m = ownedRow(r, S.mineSet, S.home);
  return { kind: "owned", label: m.label, info: m.info, mine: S.mineSet.has(r.code),
           actions: m.acts.map((a) => ({ x: a.x, code: r.code, mode: "conquest", text: a.text, alt: a.alt })) };
}

// MY ROOM: the machine's lobby layer (state machine Task 15,
// src/config/layers/lobby.json, lobby[state][room][mine] by the exclusive
// states myRoomNone / myRoomDone / myRoomLive; the methods and checks are in
// src/core/machine/lobby.js) picks the state; MY_ROOM draws it. The machine
// is the base game's (no plugin rows); the subject is {S, r}.
const LOBBY = createMachine(loadPlugins([]).machine);

/**
 * MY ROOM's state: "none" (no room of mine), "done" (gone or stalled) or
 * "live" (listed and open).
 * @param {object} S  the lobby state (S.mine: MY ROOM's code, "" = none)
 * @param {object} [r] my room's row on the relay's list
 * @returns {"none"|"done"|"live"}
 */
function myRoomState(S, r){
  return LOBBY.value("lobby", "room", "mine", undefined, { S, r });
}
const MY_ROOM = {
  none: () => pickRow("myRoom", "create", t("lobby.myRoomNew"), t("lobby.myRoomNewSub")),
  done: () => pickRow("myRoom", "create", t("lobby.myRoomDone"), t("lobby.myRoomDoneSub")),
  live: (S, r) => roomRow(r, t("lobby.myRoom", { code: r.code })),
};

// another room on the list: an owned maze or a plain room
const LISTED = {
  owned: (r, S) => ownedRowOf(r, S),
  room: (r) => roomRow(r, (r.name || r.code) + (r.hid ? " · #" + r.hid : "")),
};

function errorRow(text){ return { kind: "error", label: text, info: "", actions: [] }; }

/**
 * The list the view draws, top to bottom, as plain data.
 * @returns {Array<{kind:string, label:string, info:string, mine?:boolean,
 *   actions:Array<{x:string, code?:string, mode?:string, text:string, alt:boolean}>}>}
 */
function rowsOf(S){
  // a lang key (or a status line the net already translated: t() returns it)
  const errors = [S.refused && t(S.refused, S.refusedArgs), S.err && t(S.err)].filter(Boolean).map(errorRow);
  const mine = S.mine ? S.rooms.find((r) => r.code === S.mine) : undefined;
  const myKey = myRoomState(S, mine);
  const others = S.rooms.filter((r) => r.code !== S.mine)
    .map((r) => LISTED[r.kind === "owned" ? "owned" : "room"](r, S));
  return [
    ...errors,
    pickRow("maze", "maze", t("lobby.myMaze"), S.owned ? t("conquest.won") : t("lobby.myMazeSub")),
    MY_ROOM[myKey](S, mine),
    ...others,
  ];
}

/** The panel's fixed texts: the title (id · nick), the nick field, the bar. */
function panelOf(id, nick){
  return { title: t("lobby.title", { id }) + (nick ? " · " + nick : ""),
           hint: t("lobby.nickHint", { id }), nick: nick || "",
           refresh: t("lobby.refresh"), close: t("lobby.close") };
}

export { rowActions, ownedRow, initial, update, createStore, rowsOf, panelOf, myRoomState };
