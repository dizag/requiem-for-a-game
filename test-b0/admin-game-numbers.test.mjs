// test-b0/admin-game-numbers.test.mjs — owner 2026-12-13: the admin page
// edits the game numbers (saved in PAC_GAME_NUMBERS); every new maze plays
// with them, no restart. Only the numbers the maze itself reads.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { NUMBERS, CONV, CONFIG } from "../src/config/numbers.js";
import { inMaze, OUTSIDE_MAZE } from "../src/config/numbers-scope.js";
import { numberGroups, gameEdit, gameReset } from "../src/app/admin/model.js";
const require = createRequire(import.meta.url);
const { GameTune } = require("../server/admin/game-tune.cjs");
const { AdminFeed } = require("../server/admin/admin-feed.cjs");

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "game-")), "g.json");
const tuneAt = (p, saved = {}) => new GameTune({ fs, path: p, numbers: NUMBERS, conv: CONV, base: CONFIG.base, inMaze, saved });

test("inMaze: a prefix ends in a dot, anything else is an exact path", () => {
  assert.equal(inMaze("hero.speed.base"), true);
  assert.equal(inMaze("relay.resumeMs"), false);
  assert.equal(inMaze("siege.attackCool"), false);
  assert.equal(inMaze("siege.attackCoolX"), true, "an exact path is not a prefix");
  assert.ok(Object.isFrozen(OUTSIDE_MAZE));
});

test("GameTune: only the maze's numbers; checks, saves, null drops, current() is internal", () => {
  const p = tmp();
  const t = tuneAt(p);
  assert.ok(t.editable.includes("HERO_PACE") && t.editable.includes("KILL_MC"));
  assert.ok(!t.editable.some((k) => !inMaze(NUMBERS[k].at)));
  assert.equal(t.save("no"), "shape");
  assert.equal(t.save({}), "empty");
  assert.equal(t.save({ NOPE: 1 }), "field");
  const out = Object.keys(NUMBERS).find((k) => !inMaze(NUMBERS[k].at));
  assert.equal(t.save({ [out]: 1 }), "field", "a number read outside the maze stays read-only");
  assert.equal(t.save({ HERO_PACE: NUMBERS.HERO_PACE.max + 1 }), "range");
  assert.equal(t.save({ HERO_PACE: -1 }), "range");
  assert.equal(fs.existsSync(p), false, "nothing written on a refusal");
  assert.equal(t.save({ HERO_PACE: 500, KILL_MC: 40 }), null);
  assert.deepEqual(JSON.parse(fs.readFileSync(p, "utf8")), { HERO_PACE: 500, KILL_MC: 40 });
  assert.deepEqual(t.current(), { HERO_PACE: 500, KILL_MC: CONV.cellPct(40, CONFIG.base) });
  assert.equal(t.save({ KILL_MC: null }), null);
  assert.deepEqual(t.info(), { on: true, editable: t.editable, saved: { HERO_PACE: 500 } });
  assert.equal(tuneAt("").save({ HERO_PACE: 500 }), "off");
});

test("GameTune: a saved file with junk keeps the good values; a broken file is {}", () => {
  const p = tmp();
  fs.writeFileSync(p, JSON.stringify({ HERO_PACE: 600, KILL_MC: -3, NOPE: 1 }));
  const t = tuneAt(p, GameTune.readFile(fs, p, () => {}));
  assert.deepEqual(t.info().saved, { HERO_PACE: 600 });
  fs.writeFileSync(p, "{oops");
  const logs = [];
  assert.deepEqual(GameTune.readFile(fs, p, (s) => logs.push(s)), {});
  assert.equal(logs.length, 1);
  assert.deepEqual(GameTune.readFile(fs, "", () => {}), {});
});

test("feed: adminGame answers ok with the saved values, or why", () => {
  const sent = [];
  const ws = { send: (s) => sent.push(JSON.parse(s)) };
  const game = { info: () => ({ on: true, editable: [], saved: { HERO_PACE: 500 } }), save: (n) => (n.HERO_PACE ? null : "empty") };
  const feed = Object.assign(Object.create(AdminFeed.prototype), { game });
  assert.equal(feed.handles("adminGame"), true);
  feed.handle(ws, { t: "adminGame", nums: { HERO_PACE: 500 } });
  feed.handle(ws, { t: "adminGame", nums: {} });
  assert.deepEqual(sent, [{ t: "adminGame", ok: true, saved: { HERO_PACE: 500 } }, { t: "adminGame", ok: false, why: "empty" }]);
});

test("page model: rows carry the box; gameEdit sends changes only, an emptied box drops", () => {
  const game = { on: true, editable: ["HERO_PACE", "KILL_MC"], saved: { HERO_PACE: 500 } };
  const rows = numberGroups(CONFIG, NUMBERS, game).flatMap((g) => g.rows);
  const row = (n) => rows.find((r) => r.name === n);
  assert.deepEqual([row("HERO_PACE").editable, row("HERO_PACE").saved, row("HERO_PACE").mark], [true, 500, "admin.numbers.savedMark"]);
  assert.deepEqual([row("KILL_MC").saved, row("KILL_MC").mark], [null, ""]);
  const out = rows.find((r) => !inMaze(r.path));
  assert.deepEqual([out.editable, out.mark], [false, "admin.numbers.outside"]);
  assert.equal(numberGroups(CONFIG, NUMBERS).flat().every((g) => g.rows.every((r) => !r.editable)), true, "off: no box");
  assert.deepEqual(gameEdit([{ name: "HERO_PACE", text: "500" }, { name: "KILL_MC", text: "" }], rows), { nums: {} });
  assert.deepEqual(gameEdit([{ name: "HERO_PACE", text: "" }, { name: "KILL_MC", text: " 40 " }], rows),
                   { nums: { HERO_PACE: null, KILL_MC: 40 } });
  assert.equal(gameEdit([{ name: "KILL_MC", text: "abc" }], rows).bad.name, "KILL_MC");
  assert.deepEqual(gameEdit([{ name: out.name, text: "5" }], rows), { nums: {} }, "a grey box is ignored");
  assert.deepEqual(gameReset(game), { HERO_PACE: null });
});

test("newRoom: the admin's numbers go under the creator's own into a new maze", () => {
  const src = fs.readFileSync(new URL("../server/join/steps-new-room.cjs", import.meta.url), "utf8");
  assert.match(src, /numbers: \{ \.\.\.adm, \.\.\.\(r\.worldOpts\.numbers \|\| \{\}\) \}/);
  assert.match(src, /"gameNums"\]/);
  const net = fs.readFileSync(new URL("../net-server.js", import.meta.url), "utf8");
  assert.match(net, /gameNums: \(\) => ADMIN_NUMS\.game\.current\(\)/);
  assert.match(net, /game: ADMIN_NUMS\.game/);
  const an = fs.readFileSync(new URL("../server/compose/admin-numbers.cjs", import.meta.url), "utf8");
  assert.match(an, /PAC_GAME_NUMBERS/);
});
