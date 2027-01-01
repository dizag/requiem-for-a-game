// lobby-stats.test.mjs — owner 2027-01-02: the start screen is PLAY, the view
// toggle and the numbers of the world with the lag; nothing else.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createStatsFeed, statRows } from "../src/app/lobby/stats.js";
import { LOBBY_STATS as CFG } from "../src/config/lobby-stats.js";

const COUNTS = { online: 2, today: 3, players: 14, mazes: 9, attacked: 0 };
// each answer takes the next of `times`
function feed(times, answer = { ok: true, json: async () => COUNTS }){
  let t = 0, i = 0;
  return createStatsFeed({ cfg: CFG, now: () => t,
    fetch: async (url) => { assert.equal(url, "/stats"); t += times[i++]; return answer; } });
}

test("the lag is the quickest of the last answers, an old quick one forgotten", async () => {
  const f = feed([300, 42.4, 90, 90, 90, 90, 90]);
  assert.deepEqual(await f.ask(), { counts: COUNTS, lag: 300 });
  assert.equal((await f.ask()).lag, 42);
  for (let i = 0; i < 4; i++) assert.equal((await f.ask()).lag, 42);
  assert.equal((await f.ask()).lag, 90);
});

test("no answer, or a refused one, is null", async () => {
  assert.equal(await feed([5], { ok: false }).ask(), null);
  const dead = createStatsFeed({ cfg: CFG, now: () => 0, fetch: async () => { throw new Error("off"); } });
  assert.equal(await dead.ask(), null);
});

test("rows: every number has its label; the lag has its level; unknown = a dash, same rows", () => {
  const rows = statRows({ counts: COUNTS, lag: 42 }, CFG);
  assert.deepEqual(rows.map((r) => r.value), ["2", "3", "14", "9", "0", "42 ms"]);
  assert.equal(rows.at(-1).level, "good");
  assert.equal(statRows({ counts: COUNTS, lag: 150 }, CFG).at(-1).level, "fair");
  assert.equal(statRows({ counts: COUNTS, lag: 900 }, CFG).at(-1).level, "poor");
  for (const r of rows) assert.doesNotMatch(r.label, /^lobby\./);
  const none = statRows(null, CFG);
  assert.deepEqual(none.map((r) => r.label), rows.map((r) => r.label));
  assert.ok(none.every((r) => r.value === "—"));
});

test("the start panel: PLAY's list, the numbers, the view toggle; no shop, fee, tempo or close", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const panel = html.match(/<template id="lobbyPanelTpl">.*?<\/template>/s)[0];
  assert.match(panel, /<dl class="stats"/);
  assert.match(panel, /data-view-toggle/);
  assert.doesNotMatch(panel, /data-slot|data-x|shop|close/i);
  assert.match(html, /<template id="lobbyStatTpl"><div><dt><\/dt><dd><\/dd><\/div><\/template>/);
});
