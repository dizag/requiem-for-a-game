// src/app/admin/square-card.js — admin world map Task 2: the admin's world
// map and its square card, as plain data. Pure: no DOM, no socket, no time.
//
// adminMapModel(msg, watched): the relay's {t:"adminMap", squares}
//   (server/admin/admin-map.cjs) as the players' map model (worldmap/
//   model.js mapModel: no here, no fog, no goal); a busy square (a game in
//   play) carries the pulsing frame (attacked), the watched code the
//   viewing frame.
// squareAction(sq): what a click on a square does — "watch" a taken or
//   busy one, "none" for a free quiet one.
// squareOf(msg, code): the square with that code, or null.
// The card's rows are {key, value, params?} (key = the label's text key,
// params = its values): squareRows(sq) the square, mazeRows(facts, ghosts)
// the maze (maps.js mapFacts, then its ghosts), liveRows(v, names, state)
// what the watch shows now (v: the watched world's view, core/view.js;
// names: {t:"names"}; state: the rooms list's state of that room).
import { mapModel } from "../worldmap/model.js";
import { factRows } from "./maps.js";
import { t } from "../../lang/index.js";

const NOTHING = { attacked: new Set(), viewing: "" };
const squaresOf = (msg) => (msg && Array.isArray(msg.squares) ? msg.squares : []);

function adminMapModel(msg, watched){
  const squares = squaresOf(msg);
  const model = mapModel({ here: null, squares, fog: [] }, null, { ...NOTHING, viewing: String(watched || "") });
  const busy = new Set(squares.filter((s) => s && s.busy === true).map((s) => s.code));
  return { ...model, cells: model.cells.map((c) => ({ ...c, attacked: c.code !== "" && busy.has(c.code) })) };
}

const ACTION = { true: "watch", false: "none" };
const squareAction = (sq) => ACTION[!!sq && (sq.whose === "foreign" || sq.busy === true)];

const squareOf = (msg, code) => squaresOf(msg).find((s) => s && s.code === code) || null;

// a time in ms -> "YYYY-MM-DD HH:MM", UTC
const dateText = (ms) => new Date(ms).toISOString().slice(0, 16).replace("T", " ");

const set = (v) => v !== null && v !== undefined;
const BUSY = { true: "admin.square.inPlay", false: "admin.square.quiet" };
// the square's rows in their order: [key, shown?, value]
const SQUARE_ROWS = [
  ["admin.square.pos", () => true, (s) => t("admin.square.posValue", { x: s.x, y: s.y })],
  ["admin.square.code", () => true, (s) => s.code],
  ["admin.square.owner", () => true, (s) => s.label || t("admin.square.free")],
  ["admin.square.ownedAt", (s) => set(s.ownedAt), (s) => dateText(s.ownedAt)],
  ["admin.square.form", () => true, (s) => s.form],
  ["admin.square.tempo", (s) => set(s.tempo), (s) => t("admin.square.pct", { pct: s.tempo })],
  ["admin.square.fee", (s) => set(s.fee), (s) => s.fee],
  ["admin.square.attackers", () => true, (s) => s.attackers || 0],
  ["admin.square.busy", () => true, (s) => t(BUSY[s.busy === true])],
];
const squareRows = (sq) => SQUARE_ROWS.filter(([, shown]) => shown(sq)).map(([key, , value]) => ({ key, value: value(sq) }));

// facts: mapFacts or null (the map did not load); ghosts: the record's or null
function mazeRows(facts, ghosts){
  const n = Number.isInteger(ghosts) ? ghosts : (facts ? facts.ghosts : null);
  return [...(facts ? factRows(facts) : []), { key: "admin.square.ghosts", value: n }];
}

// the room's state (adminRow state) -> the live state's text key
const LIVE_STATE = { asleep: "admin.rooms.state.asleep", running: "admin.live.inPlay" };
const liveState = (s) => (Object.hasOwn(LIVE_STATE, s) ? LIVE_STATE[s] : "admin.rooms.state.notStarted");
// a hero's status, the first that holds
const STATUS = [[(h) => h.done, "admin.live.done"], [(h) => h.alive, "admin.live.alive"], [() => true, "admin.live.caught"]];
const statusOf = (h) => t(STATUS.find(([hit]) => hit(h))[1]);

function liveRows(v, names, state){
  const list = Array.isArray(names) ? names : [];
  const seats = v.heroes.map((h, i) => [h, i]).filter(([, i]) => list[i] !== null);
  return [
    { key: "admin.live.state", value: t(liveState(state)) },
    { key: "admin.live.dots", value: v.dots.length },
    { key: "admin.live.ghosts", value: v.ghosts.length },
    ...seats.map(([h, i]) => ({ key: "admin.live.player", params: { name: list[i] || t("admin.maps.seat", { n: i + 1 }) },
                                value: t("admin.live.playerValue", { score: h.score, status: statusOf(h) }) })),
  ];
}

export { adminMapModel, squareAction, squareOf, squareRows, mazeRows, liveRows, dateText };
