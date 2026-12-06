// admin-square-card.test.mjs — admin world map Task 2: the admin map's
// model (busy = the pulsing frame, watched = the viewing frame), what a
// click on a square does, and the data card's rows. Pure: no DOM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { adminMapModel, squareAction, squareOf, squareRows, mazeRows, liveRows, dateText }
  from "../src/app/admin/square-card.js";
import { t } from "../src/lang/index.js";

const taken = { x: 1, y: 2, whose: "foreign", label: "Ann", home: { x: 1, y: 2 }, tempo: 100, code: "SQ-A",
                form: "classic", busy: false, fee: 7, attackers: 2, ownedAt: Date.UTC(2026, 11, 6, 9, 5), ghosts: 3 };
const free = { x: 0, y: 0, whose: "empty", label: "", home: null, tempo: 100, code: "SQ-F",
               form: "portals", busy: true, fee: null, attackers: 0, ownedAt: null, ghosts: null };
const quiet = { ...free, code: "SQ-Q", x: 2, y: 0, busy: false };
const msg = { t: "adminMap", squares: [taken, free, quiet] };

test("adminMapModel: every square, no fog; busy pulses, the watched one is framed", () => {
  const m = adminMapModel(msg, "SQ-A");
  assert.equal(m.cells.length, 3);
  const by = Object.fromEntries(m.cells.map((c) => [c.code, c]));
  assert.equal(by["SQ-A"].fill, "foreign");
  assert.equal(by["SQ-F"].fill, "empty");
  assert.equal(by["SQ-F"].attacked, true, "busy -> the pulsing frame");
  assert.equal(by["SQ-A"].attacked, false);
  assert.equal(by["SQ-A"].viewing, true);
  assert.equal(by["SQ-F"].viewing, false);
  assert.ok(!m.cells.some((c) => c.fill === "fog"));
});

test("adminMapModel: no message or no squares draws nothing", () => {
  assert.deepEqual(adminMapModel(null, "").cells, []);
  assert.deepEqual(adminMapModel({ t: "adminMap" }, "").cells, []);
});

test("squareAction: a taken or busy square is watched; a free quiet one does nothing", () => {
  assert.equal(squareAction(taken), "watch");
  assert.equal(squareAction(free), "watch");
  assert.equal(squareAction(quiet), "none");
  assert.equal(squareAction(null), "none");
});

test("squareOf: the square by its code, or null", () => {
  assert.equal(squareOf(msg, "SQ-F"), free);
  assert.equal(squareOf(msg, "nope"), null);
  assert.equal(squareOf(null, "SQ-F"), null);
});

test("squareRows: a taken square shows owner label, when owned, fee; a free one says free, no fee row", () => {
  const rows = Object.fromEntries(squareRows(taken).map((r) => [r.key, r.value]));
  assert.equal(rows["admin.square.pos"], t("admin.square.posValue", { x: 1, y: 2 }));
  assert.equal(rows["admin.square.code"], "SQ-A");
  assert.equal(rows["admin.square.owner"], "Ann");
  assert.equal(rows["admin.square.ownedAt"], "2026-12-06 09:05");
  assert.equal(rows["admin.square.form"], "classic");
  assert.equal(rows["admin.square.tempo"], t("admin.square.pct", { pct: 100 }));
  assert.equal(rows["admin.square.fee"], 7);
  assert.equal(rows["admin.square.attackers"], 2);
  assert.equal(rows["admin.square.busy"], t("admin.square.quiet"));
  const f = Object.fromEntries(squareRows(free).map((r) => [r.key, r.value]));
  assert.equal(f["admin.square.owner"], t("admin.square.free"));
  assert.ok(!("admin.square.ownedAt" in f));
  assert.ok(!("admin.square.fee" in f));
  assert.equal(f["admin.square.busy"], t("admin.square.inPlay"));
});

test("dateText: UTC, minutes", () => {
  assert.equal(dateText(Date.UTC(2026, 0, 2, 3, 4)), "2026-01-02 03:04");
});

test("mazeRows: the map facts, then the ghosts (the record's, else the map's)", () => {
  const facts = { cols: 28, rows: 31, towers: 4, portals: 2, dots: 200, energizerCells: 4, heroSeats: 3, ghosts: 4 };
  const rows = mazeRows(facts, 3);
  assert.equal(rows[0].key, "admin.maps.fact.size");
  assert.deepEqual(rows[rows.length - 1], { key: "admin.square.ghosts", value: 3 });
  assert.equal(mazeRows(facts, null).at(-1).value, 4);
  assert.deepEqual(mazeRows(null, 3), [{ key: "admin.square.ghosts", value: 3 }], "no map: ghosts only");
});

test("liveRows: state, dots left, ghosts, then one row per seat played (name, points, status)", () => {
  const v = { dots: [1, 2, 3], ghosts: [{}, {}],
              heroes: [{ score: 120, alive: true, done: false }, { score: 5, alive: false, done: false },
                       { score: 0, alive: false, done: true }, { score: 9, alive: true, done: false }] };
  const rows = liveRows(v, ["Ann", "Bob", "Cy", null], "running");
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.key, r.value]), [
    ["admin.live.state", t("admin.live.inPlay")], ["admin.live.dots", 3], ["admin.live.ghosts", 2]]);
  const players = rows.slice(3);
  assert.equal(players.length, 3, "a seat nobody plays (null) is left out");
  assert.deepEqual(players[0], { key: "admin.live.player", params: { name: "Ann" },
                                 value: t("admin.live.playerValue", { score: 120, status: t("admin.live.alive") }) });
  assert.equal(players[1].value, t("admin.live.playerValue", { score: 5, status: t("admin.live.caught") }));
  assert.equal(players[2].value, t("admin.live.playerValue", { score: 0, status: t("admin.live.done") }));
  assert.equal(liveRows(v, [], "asleep")[0].value, t("admin.rooms.state.asleep"));
  assert.deepEqual(liveRows(v, [], "running")[3].params, { name: t("admin.maps.seat", { n: 1 }) },
                   "names not here yet: the seat's number");
});
