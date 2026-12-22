// admin-players-view.test.mjs — players-admin Task 11: the Players tab's
// view (src/app/admin/players/view.js) on admin.html's real markup, parsed
// by the mini DOM double (helpers/mini-dom.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseDocument } from "./helpers/mini-dom.mjs";
import { createPlayersView } from "../src/app/admin/players/view.js";
import { SORT0 } from "../src/app/admin/players/model.js";
import admin from "../src/lang/en/admin.js";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const HTML = read("../admin.html");
const HOSTILE = '<img src=x onerror="alert(1)">';

const row = (o) => ({ pid: "p1", nick: "ann", kind: "guest", first: 1, last: 2, ip: "1.2.3.4", country: "BG", city: "Sofia",
                      totalMs: 3723000, visits: 4, live: false, ban: null, ...o });

function setup(){
  const doc = parseDocument(HTML);
  const calls = [];
  const spy = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, ...a]) });
  const view = createPlayersView(doc, spy);
  return { doc, view, calls, root: doc.getElementById("admPlayers") };
}

test("admin.html: the Players section, its templates, a search landmark, a native dialog", () => {
  const doc = parseDocument(HTML);
  const sec = doc.getElementById("admPlayers");
  assert.ok(sec, "section #admPlayers");
  for (const id of ["admPlayerRowTpl", "admPlayerCardTpl", "admVisitRowTpl", "admBanRowTpl"])
    assert.ok(doc.getElementById(id)?.content.firstElementChild, id);
  assert.ok(sec.querySelector("search form input"), "a <search> holds the search form");
  assert.equal(sec.querySelector("search input").type, "search");
  assert.equal(doc.getElementById("admPlayerCardTpl").content.firstElementChild.tagName, "DIALOG");
  const heads = sec.querySelectorAll("thead th");
  assert.equal(heads.length, 7);
  for (const th of heads){
    assert.equal(th.getAttribute("scope"), "col");
    assert.equal(th.firstElementChild.tagName, "BUTTON", "a sort header is a button");
    assert.equal(th.firstElementChild.type, "button");
  }
});

test("paintRows: one row per item from the template, hostile text stays text", () => {
  const { view, root } = setup();
  view.paintRows([row({ pid: "a", nick: HOSTILE, city: HOSTILE }), row({ pid: "b", nick: "", live: true, ban: "x1" })], SORT0, false);
  const trs = root.querySelectorAll('[data-f="rows"] tr');
  assert.equal(trs.length, 2);
  assert.equal(trs[0].querySelector('[data-f="nick"]').textContent, HOSTILE);
  assert.equal(trs[0].querySelector('[data-f="place"]').textContent, "BG · " + HOSTILE);
  assert.equal(root.querySelectorAll("img").length, 0, "no element made from player text");
  assert.equal(trs[0].querySelector('[data-f="ip"]').textContent, "1.2.3.4", "owner 2026-12-22: the address in the list");
  assert.equal(trs[0].children.length, root.querySelectorAll("thead th").length, "a cell under every header");
  assert.equal(trs[0].querySelector('[data-f="total"]').textContent, "1h 2m");
  assert.equal(trs[0].querySelector('[data-f="kind"]').textContent, admin["admin.players.guest"]);
  assert.equal(trs[0].querySelector('[data-f="live"]').hidden, true);
  assert.equal(trs[0].querySelector('[data-f="banned"]').hidden, true);
  // a nameless player's button reads its pid; live and stopped marks show
  assert.equal(trs[1].querySelector('[data-f="nick"]').textContent, "b");
  assert.equal(trs[1].querySelector('[data-f="live"]').hidden, false);
  assert.equal(trs[1].querySelector('[data-f="last"]').textContent, admin["admin.players.live"]);
  assert.equal(trs[1].querySelector('[data-f="banned"]').hidden, false);
  view.paintRows([], SORT0, true);
  assert.equal(root.querySelectorAll('[data-f="rows"] tr').length, 0);
  assert.match(root.querySelector('[data-f="count"]').textContent, /0/);
  assert.equal(root.querySelector('[data-f="cut"]').hidden, false);
});

test("sort headers: a click calls cmd.sort(key); aria-sort sits on the sorted column's th only", () => {
  const { view, root, calls } = setup();
  root.querySelector('button[data-key="nick"]').click();
  assert.deepEqual(calls, [["sort", "nick"]]);
  view.paintRows([row()], { key: "visits", dir: "asc" }, false);
  const sorted = root.querySelectorAll("th[aria-sort]");
  assert.equal(sorted.length, 1);
  assert.equal(sorted[0].getAttribute("data-col"), "visits");
  assert.equal(sorted[0].getAttribute("aria-sort"), "ascending");
  view.sorted({ key: "visits", dir: "asc" });
  assert.match(root.querySelector('[data-f="sorted"]').textContent, /ascending/);
});

test("a row's button opens the card with cmd.open(pid); a repaint keeps the focus on that player", () => {
  const { doc, view, root, calls } = setup();
  view.paintRows([row({ pid: "a" }), row({ pid: "b" })], SORT0, false);
  const b = root.querySelectorAll('[data-p="open"]')[1];
  b.click();
  assert.deepEqual(calls, [["open", "b"]]);
  b.focus();
  view.paintRows([row({ pid: "b" }), row({ pid: "a" })], SORT0, false);
  assert.equal(doc.activeElement.dataset.pid, "b");
  assert.equal(doc.activeElement.isConnected, true);
});

test("search: the form submits cmd.search(q) without leaving the page; typing calls cmd.filter(q)", () => {
  const { root, calls } = setup();
  const input = root.querySelector("search input");
  input.value = "  sofia ";
  const e = root.querySelector("search form").dispatchEvent({ type: "submit" });
  assert.equal(e.defaultPrevented, true);
  input.dispatchEvent({ type: "input" });
  root.querySelector('[data-p="refresh"]').click();
  assert.deepEqual(calls, [["search", "  sofia "], ["filter", "  sofia "], ["refresh"]]);
});

test("the card: a native modal; Stop sends {pid, scope, days} from the radios; More pages", () => {
  const { view, root, calls } = setup();
  view.openCard(row({ pid: "p9", nick: HOSTILE }));
  const d = root.querySelector("dialog");
  assert.equal(d.open, true);
  assert.equal(d.querySelector('[data-f="nick"]').textContent, HOSTILE);
  assert.equal(root.querySelectorAll("img").length, 0);
  assert.equal(d.querySelectorAll('[data-f="visitRows"] tr').length, 0, "the visits start empty");
  assert.equal(d.querySelector('[data-p="more"]').hidden, true, "no More before the first page");
  assert.equal(d.querySelector('[data-f="noVisits"]').hidden, true, "no 'none' before the first page");
  const form = d.querySelector('form[data-p="stop"]');
  e2eRadio(form, "scope", "playerIp");
  e2eRadio(form, "days", "7");
  const e = form.dispatchEvent({ type: "submit" });
  assert.equal(e.defaultPrevented, true);
  e2eRadio(form, "days", "0");
  form.dispatchEvent({ type: "submit" });
  d.querySelector('[data-p="more"]').click();
  assert.deepEqual(calls, [["stop", { pid: "p9", scope: "playerIp", days: 7 }],
                           ["stop", { pid: "p9", scope: "playerIp", days: 0 }], ["more"]]);
  view.addVisits([{ start: 1, end: 2, ms: 60000, ip: "9.9.9.9", country: "", city: HOSTILE, nick: HOSTILE, kind: "guest" }], true);
  view.addVisits([{ start: 3, end: 4, ms: 0, ip: "", country: "DE", city: "", nick: "x", kind: "account" }], false);
  const vr = d.querySelectorAll('[data-f="visitRows"] tr');
  assert.equal(vr.length, 2);
  assert.equal(vr[0].querySelector('[data-f="nick"]').textContent, HOSTILE);
  assert.equal(vr[0].querySelector('[data-f="ms"]').textContent, "1m");
  assert.equal(root.querySelectorAll("img").length, 0);
  assert.equal(d.querySelector('[data-p="more"]').hidden, true, "More hides at the end");
  view.cardNote("admin.players.why.noIp");
  assert.equal(d.querySelector('[data-f="why"]').textContent, admin["admin.players.why.noIp"]);
  d.close();
  assert.deepEqual(calls.at(-1), ["closed"]);
  assert.equal(root.querySelector("dialog"), null, "a closed card leaves the page");
});

function e2eRadio(form, name, value){
  for (const r of form.querySelectorAll('input[name="' + name + '"]')) r.checked = r.value === value;
}

test("the bans list: a label per ban, Lift only on an active one, a click calls cmd.unban(id)", () => {
  const { view, root, calls } = setup();
  view.paintBans([
    { id: "b1", pid: HOSTILE, ip: null, label: { key: "admin.players.bans.forever", until: null }, active: true },
    { id: "b2", pid: "p2", ip: "5.6.7.8", label: { key: "admin.players.bans.lifted", until: null }, active: false },
    { id: "b3", pid: null, ip: "5.6.7.8", label: { key: "admin.players.bans.until", until: 1e12 }, active: true },
  ]);
  const lis = root.querySelectorAll('[data-f="bans"] li');
  assert.equal(lis.length, 3);
  assert.equal(lis[0].querySelector('[data-f="who"]').textContent, HOSTILE);
  assert.equal(lis[0].querySelector('[data-f="label"]').textContent, admin["admin.players.bans.forever"]);
  assert.equal(lis[1].querySelector('[data-f="who"]').textContent, "p2 · 5.6.7.8");
  assert.equal(lis[1].querySelector('[data-p="lift"]'), null, "no Lift on a lifted ban");
  assert.match(lis[2].querySelector('[data-f="label"]').textContent, /^until /);
  lis[2].querySelector('[data-p="lift"]').click();
  assert.deepEqual(calls, [["unban", "b3"]]);
  assert.equal(root.querySelectorAll("img").length, 0);
  view.paintBans([]);
  assert.equal(root.querySelectorAll('[data-f="bans"] li').length, 1, "the none line");
});

test("the stats: now, today, week, by country", () => {
  const { view, root } = setup();
  view.paintStats({ now: 2, today: 5, week: 9, countries: [["BG", 3], [HOSTILE, 1]] });
  const f = (k) => root.querySelector('[data-f="' + k + '"]').textContent;
  assert.deepEqual([f("now"), f("today"), f("week")], ["2", "5", "9"]);
  assert.equal(f("countries"), "BG 3 · " + HOSTILE + " 1");
  assert.equal(root.querySelectorAll("img").length, 0);
});

test("the DB-IP attribution is on the page, with a real link", () => {
  const { root } = setup();
  const a = root.querySelector('a[href="https://db-ip.com"]');
  assert.ok(a);
  assert.equal(a.textContent, "DB-IP");
  assert.match(a.parentNode.textContent, /IP geolocation by/);
  assert.match(a.parentNode.textContent, /CC BY 4\.0/);
});

test("every admin.players.* key used exists in src/lang/en/admin.js", () => {
  const files = ["../admin.html", "../src/app/admin/players/view.js", "../src/app/admin/players/commands.js",
                 "../src/app/admin/players/model.js"];
  const used = new Set(files.flatMap((f) => read(f).match(/admin\.players\.[\w.]*\w/g) || []));
  assert.ok(used.size > 30);
  const missing = [...used].filter((k) => !Object.hasOwn(admin, k));
  assert.deepEqual(missing, []);
});

test("no HTML strings or innerHTML in the Players tab's code", () => {
  for (const f of ["view.js", "commands.js", "model.js"]){
    const src = read("../src/app/admin/players/" + f);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|<[a-z]+[\s>]/i, f);
  }
});

test("the card: 'No ended visits yet.' only after a reply with no items", () => {
  const { view, root } = setup();
  view.openCard(row({}));
  const d = root.querySelector("dialog");
  view.addVisits([], false);
  assert.equal(d.querySelector('[data-f="noVisits"]').hidden, false);
  assert.equal(d.querySelector('[data-p="more"]').hidden, true);
});

test("reset (a logout) clears the figures, the count, the rows and the bans", () => {
  const { view, root } = setup();
  view.paintStats({ now: 3, today: 9, week: 12, countries: [["BG", 4]] });
  view.paintRows([row({})], SORT0, true);
  view.sorted(SORT0);
  view.reset();
  for (const f of ["now", "today", "week", "countries", "count", "sorted"])
    assert.equal(root.querySelector('[data-f="' + f + '"]').textContent, "", f);
  assert.equal(root.querySelector('[data-f="cut"]').hidden, true);
  assert.equal(root.querySelectorAll('[data-f="rows"] tr').length, 0);
});

test("texts() lives in src/app/admin/texts.js; both admin views import it from there", async () => {
  const { texts } = await import("../src/app/admin/texts.js");
  const doc = parseDocument('<div id="r"><b data-t="admin.players.title"></b><input data-t-placeholder="admin.players.search"></div>');
  texts(doc.getElementById("r"));
  assert.equal(doc.querySelector("b").textContent, admin["admin.players.title"]);
  assert.equal(doc.querySelector("input").getAttribute("placeholder"), admin["admin.players.search"]);
  for (const f of ["../src/app/admin/view.js", "../src/app/admin/players/view.js"]){
    const src = read(f);
    assert.match(src, /import \{ texts \} from "\.\.?\/(\.\.\/)?texts\.js"|import \{ texts \} from "\.\/texts\.js"|import \{ texts \} from "\.\.\/texts\.js"/, f);
    assert.doesNotMatch(src, /function texts\(/, f);
  }
});

test("the live-only box: change calls cmd.liveOnly(checked); paintLive shows the count; reset unchecks", () => {
  const { view, calls, root } = setup();
  const box = root.querySelector('input[data-p="liveOnly"]');
  assert.ok(box, "the checkbox is in admin.html");
  assert.equal(box.type, "checkbox");
  box.checked = true;
  box.dispatchEvent({ type: "change" });
  assert.deepEqual(calls.at(-1), ["liveOnly", true]);
  view.paintLive(3);
  assert.equal(root.querySelector('[data-f="liveCount"]').textContent, "3 playing now");
  view.reset();
  assert.equal(box.checked, false);
  assert.equal(root.querySelector('[data-f="liveCount"]').textContent, "");
});
