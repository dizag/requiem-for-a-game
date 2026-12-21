// admin-players-commands.test.mjs — players-admin Task 11: the Players
// tab's controller (src/app/admin/players/commands.js): what it sends,
// how onMsg dispatches the replies to the view, the card's paging and the
// timer's skip while the card is open.
import { test } from "node:test";
import assert from "node:assert/strict";
import { PlayersCommands } from "../src/app/admin/players/commands.js";

function setup({ hidden } = {}){
  const sent = [], painted = [], asks = [];
  const view = new Proxy({}, { get: (_, k) => (...a) => painted.push([k, ...a]) });
  // the page's confirm port: what it was asked, and the go to call on yes
  const confirm = (what, go) => asks.push({ what, go });
  const p = PlayersCommands({ send: (m) => sent.push(m), now: () => 1000, confirm, hidden });
  p.bind(view);
  return { p, sent, painted, asks, of: (k) => painted.filter((c) => c[0] === k) };
}
const row = (pid, o) => ({ pid, nick: pid, kind: "guest", last: 0, live: false, totalMs: 0, visits: 0, ...o });
const players = (rows, bans = [], more = false) =>
  ({ t: "adminPlayers", stats: { now: 1, today: 2, week: 3, countries: [] }, rows, bans, more, geoNote: true });

test("the messages it sends: refresh(q), visits(pid, before), ban(pid, scope, days), unban(id)", () => {
  const { p, sent } = setup();
  p.refresh();
  p.refresh("sof");
  p.visits("p1");
  p.visits("p1", "9|v");
  p.ban("p1", "playerIp", 7);
  p.unban("b1");
  assert.deepEqual(sent, [
    { t: "adminPlayers" }, { t: "adminPlayers", q: "sof" },
    { t: "adminVisits", pid: "p1" }, { t: "adminVisits", pid: "p1", before: "9|v" },
    { t: "adminBan", pid: "p1", scope: "playerIp", days: 7 }, { t: "adminUnban", id: "b1" },
  ]);
});

test("onMsg: adminPlayers paints stats, sorted rows and labelled bans; unknown types are ignored", () => {
  const { p, painted, of } = setup();
  p.onMsg(players([row("a", { last: 5 }), row("b", { last: 9 })],
                  [{ id: "x", pid: "a", ip: null, until: null, at: 1, lifted: null },
                   { id: "y", pid: "b", ip: null, until: 500, at: 1, lifted: null }], true));
  assert.deepEqual(of("paintStats")[0][1], { now: 1, today: 2, week: 3, countries: [] });
  const [, rows, sort, more] = of("paintRows")[0];
  assert.deepEqual(rows.map((r) => r.pid), ["b", "a"]);
  assert.deepEqual(sort, { key: "last", dir: "desc" });
  assert.equal(more, true);
  const bans = of("paintBans")[0][1];
  assert.deepEqual(bans.map((b) => [b.id, b.active, b.label.key]),
                   [["x", true, "admin.players.bans.forever"], ["y", false, "admin.players.bans.until"]]);
  const n = painted.length;
  p.onMsg({ t: "toString" });
  p.onMsg({ t: "adminRooms" });
  p.onMsg({});
  p.onMsg(null);
  assert.equal(painted.length, n);
});

test("the same list again (the timer's refresh) paints nothing; a changed one repaints", () => {
  const { p, of } = setup();
  p.onMsg(players([row("a")]));
  p.onMsg(players([row("a")]));
  assert.equal(of("paintRows").length, 1);
  assert.equal(of("paintStats").length, 1);
  p.onMsg(players([row("a", { visits: 1 })]));
  assert.equal(of("paintRows").length, 2);
  p.reset();
  p.onMsg(players([row("a", { visits: 1 })]));
  assert.equal(of("paintRows").length, 3, "a reset forgets the last list");
});

test("sort and filter repaint the rows kept; search also asks the relay with q", () => {
  const { p, sent, of } = setup();
  p.onMsg(players([row("a", { nick: "Zed" }), row("b", { nick: "amy", city: "Sofia" })]));
  p.sort("nick");
  assert.deepEqual(of("paintRows").at(-1)[1].map((r) => r.pid), ["b", "a"]);
  assert.deepEqual(of("sorted").at(-1)[1], { key: "nick", dir: "asc" });
  p.filter(" sofia ");
  assert.deepEqual(of("paintRows").at(-1)[1].map((r) => r.pid), ["b"]);
  assert.deepEqual(sent, []);
  p.search("sofia");
  assert.deepEqual(sent, [{ t: "adminPlayers", q: "sofia" }]);
  // a fresh list (as after a ban) keeps the q on the page
  p.onMsg(players([row("a"), row("b", { city: "Sofia" }), row("c")]));
  assert.deepEqual(of("paintRows").at(-1)[1].map((r) => r.pid), ["b"]);
  p.refresh();
  assert.deepEqual(sent.at(-1), { t: "adminPlayers", q: "sofia" });
});

test("the card: opening asks the first visits page; More pages with next until null; other pids are dropped", () => {
  const { p, sent, of } = setup();
  p.onMsg(players([row("a"), row("b")]));
  p.open("nobody");
  assert.equal(of("openCard").length, 0);
  assert.deepEqual(sent, []);
  p.open("a");
  assert.equal(of("openCard")[0][1].pid, "a");
  assert.deepEqual(sent, [{ t: "adminVisits", pid: "a" }], "the first page is asked on open");
  p.more();
  p.more();                                     // the first page is still on its way: no second ask
  assert.deepEqual(sent, [{ t: "adminVisits", pid: "a" }]);
  p.onMsg({ t: "adminVisits", pid: "b", items: [{ start: 1 }], next: "x" });
  assert.equal(of("addVisits").length, 0);
  p.onMsg({ t: "adminVisits", pid: "a", items: [{ start: 1 }], next: "7|v1" });
  assert.deepEqual(of("addVisits")[0].slice(1), [[{ start: 1 }], true]);
  p.more();
  assert.deepEqual(sent.at(-1), { t: "adminVisits", pid: "a", before: "7|v1" });
  p.onMsg({ t: "adminVisits", pid: "a", items: [], next: null });
  assert.deepEqual(of("addVisits")[1].slice(1), [[], false]);
  p.more();
  assert.equal(sent.length, 2, "no More after next: null");
});

test("the timer skips while the card is open; a ban answer closes the card or says why", () => {
  const { p, sent, asks, of } = setup();
  p.onMsg(players([row("a")]));
  p.tick();
  assert.equal(sent.length, 1);
  p.open("a");                                   // + its first visits page
  p.tick();
  assert.equal(sent.length, 2);
  p.stop({ pid: "a", scope: "player", days: 0 });
  p.stop({ pid: "a", scope: "player", days: 0 });   // waiting on the confirm: asks again, sends nothing
  assert.equal(sent.length, 2);
  asks.at(-1).go();
  assert.deepEqual(sent.at(-1), { t: "adminBan", pid: "a", scope: "player", days: 0 });
  for (const [why, key] of [["noIp", "admin.players.why.noIp"], ["noPlayer", "admin.players.why.noPlayer"],
                            ["bad", "admin.players.why.bad"], ["toString", "admin.players.why.bad"], [undefined, "admin.players.why.bad"]]){
    p.onMsg({ t: "adminBan", ok: false, why });
    assert.equal(of("cardNote").at(-1)[1], key);
    p.stop({ pid: "a", scope: "player", days: 0 });   // the answer frees STOP again
    asks.at(-1).go();
  }
  p.onMsg({ t: "adminBan", ok: true, ban: {}, kicked: 1 });
  assert.equal(of("closeCard").length, 1);
  const n = sent.length;
  p.closed();
  p.tick();
  assert.equal(sent.length, n + 1, "the timer runs again once the card is closed");
  p.onMsg({ t: "adminUnban", ok: true, id: "b" });   // the fresh adminPlayers follows; nothing sent here
  assert.equal(sent.length, n + 1);
});

test("reset forgets the rows, the q and the card (a logout)", () => {
  const { p, sent } = setup();
  p.onMsg(players([row("a")]));
  p.search("zz");
  p.open("a");
  p.reset();
  p.tick();
  assert.deepEqual(sent.at(-1), { t: "adminPlayers" });
});

test("STOP asks the page first (who, scope and length keys); only yes sends, and once", () => {
  const { p, sent, asks } = setup();
  p.onMsg(players([row("a", { nick: "<b>Amy</b>" })]));
  p.open("a");
  const n = sent.length;
  p.stop({ pid: "a", scope: "playerIp", days: 7 });
  assert.equal(sent.length, n, "nothing goes before the yes");
  assert.deepEqual(asks[0].what, { who: "<b>Amy</b>", scope: "admin.players.stop.playerIp", length: "admin.players.stop.week" });
  asks[0].go();
  asks[0].go();                                  // a double yes / double click: one adminBan
  p.stop({ pid: "a", scope: "playerIp", days: 7 });
  assert.equal(asks.length, 1, "STOP waits for the relay's answer");
  assert.deepEqual(sent.slice(n), [{ t: "adminBan", pid: "a", scope: "playerIp", days: 7 }]);
  p.onMsg({ t: "adminBan", ok: false, why: "noIp" });
  p.stop({ pid: "a", scope: "player", days: 0 });
  assert.deepEqual(asks[1].what, { who: "<b>Amy</b>", scope: "admin.players.stop.player", length: "admin.players.stop.forever" });
  p.closed();
  asks[1].go();                                  // a yes after the card closed sends nothing
  assert.equal(sent.length, n + 1);
  p.open("a");
  p.stop({ pid: "a", scope: "nobody", days: 3 });  // not a choice of the form: not asked, not sent
  assert.equal(asks.length, 2);
});

test("the timer skips while the page is hidden (the hidden port)", () => {
  let hide = true;
  const { p, sent } = setup({ hidden: () => hide });
  p.tick();
  assert.deepEqual(sent, []);
  hide = false;
  p.tick();
  assert.deepEqual(sent, [{ t: "adminPlayers" }]);
});

test("liveOnly keeps live rows, survives a refresh's new rows, paints the live count; reset clears it", () => {
  const { p, sent, of } = setup();
  p.onMsg(players([row("a", { live: true }), row("b")]));
  assert.deepEqual(of("paintLive").at(-1), ["paintLive", 1]);
  const n = sent.length;
  p.liveOnly(true);
  assert.equal(sent.length, n, "no relay refresh");
  assert.deepEqual(of("paintRows").at(-1)[1].map((r) => r.pid), ["a"]);
  p.onMsg(players([row("a", { live: true }), row("b"), row("c", { live: true })]));
  assert.deepEqual(of("paintRows").at(-1)[1].map((r) => r.pid).sort(), ["a", "c"]);
  assert.deepEqual(of("paintLive").at(-1), ["paintLive", 2]);
  p.reset();
  p.onMsg(players([row("a", { live: true }), row("b")]));
  assert.equal(of("paintRows").at(-1)[1].length, 2, "reset cleared the flag");
});
