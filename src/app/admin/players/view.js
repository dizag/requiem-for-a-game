// src/app/admin/players/view.js — players-admin Task 11: the Players tab's
// only DOM code. The markup is admin.html's section #admPlayers and its
// templates (admPlayerRowTpl, admPlayerCardTpl, admVisitRowTpl,
// admBanRowTpl); this clones them and fills [data-f] fields through
// textContent and dataset only — a nick, a city, a pid or an address is
// player data and never becomes markup. The section's own [data-p]
// controls (not the page's [data-x]) go to cmd:
//   click  sort -> cmd.sort(key)    open -> cmd.open(pid)   lift -> cmd.unban(id)
//          more -> cmd.more()       refresh -> cmd.refresh()
//   submit search -> cmd.search(q)  stop -> cmd.stop({pid, scope, days})
//   input  the search box -> cmd.filter(q)
//   change the live-only box -> cmd.liveOnly(checked)
//   the card closes -> cmd.closed()
// paint*: paintStats(stats), paintLive(n), paintRows(rows, sort, cut), paintBans(bans),
// sorted(sort), openCard(row), addVisits(items, more), cardNote(key),
// closeCard(), reset().
import { t } from "../../../lang/index.js";
import { texts } from "../texts.js";
import { fmtDuration, placeOf } from "./model.js";

const KIND = Object.freeze({ guest: "admin.players.guest", account: "admin.players.account" });
const DIR = Object.freeze({ asc: "ascending", desc: "descending" });
const DIR_KEY = Object.freeze({ asc: "admin.players.sort.asc", desc: "admin.players.sort.desc" });
const COL_KEY = Object.freeze({
  nick: "admin.players.col.nick", kind: "admin.players.col.kind", place: "admin.players.col.place",
  ip: "admin.players.col.ip",
  last: "admin.players.col.last", total: "admin.players.col.total", visits: "admin.players.col.visits",
});

const stamp = new Intl.DateTimeFormat(undefined, { dateStyle: "short", timeStyle: "short" });
const when = (ms) => (Number(ms) > 0 ? stamp.format(Number(ms)) : t("admin.players.never"));
const kindText = (k) => (typeof k === "string" && Object.hasOwn(KIND, k) ? t(KIND[k]) : String(k ?? ""));
const lastText = (r) => (r.live ? t("admin.players.live") : when(r.last));
const field = (el, f) => el.querySelector('[data-f="' + f + '"]');
const setF = (el, f, text) => { field(el, f).textContent = String(text ?? ""); };

function createPlayersView(doc, cmd){
  const root = doc.getElementById("admPlayers");
  const clone = (id) => {
    const el = doc.getElementById(id).content.firstElementChild.cloneNode(true);
    texts(el);
    return el;
  };
  const search = root.querySelector('form[data-p="search"]');
  const box = search.querySelector('input[name="q"]');
  const liveBox = root.querySelector('input[data-p="liveOnly"]');
  let dialog = null;

  texts(root);
  for (const b of root.querySelectorAll('button[data-p="sort"]')) b.setAttribute("aria-description", t("admin.players.sortable"));

  const CLICK = Object.freeze({
    sort: (b) => cmd.sort(b.dataset.key),
    open: (b) => cmd.open(b.dataset.pid),
    lift: (b) => cmd.unban(b.dataset.id),
    more: () => cmd.more(),
    refresh: () => cmd.refresh(),
  });
  const checked = (form, name) => (form.querySelector('input[name="' + name + '"]:checked') || { value: "" }).value;
  const SUBMIT = Object.freeze({
    search: () => cmd.search(box.value),
    stop: (f) => cmd.stop({ pid: f.dataset.pid, scope: checked(f, "scope"), days: Number(checked(f, "days")) }),
  });
  const act = (table, el, e) => {
    const p = el && el.getAttribute("data-p");
    if (!p || !Object.hasOwn(table, p)) return;
    if (e.type === "submit") e.preventDefault();
    table[p](el, e);
  };
  root.addEventListener("click", (e) => act(CLICK, e.target.closest && e.target.closest("button[data-p]"), e));
  root.addEventListener("submit", (e) => act(SUBMIT, e.target.closest && e.target.closest("form[data-p]"), e));
  box.addEventListener("input", () => cmd.filter(box.value));
  liveBox.addEventListener("change", () => cmd.liveOnly(liveBox.checked));

  function rowEl(r){
    const el = clone("admPlayerRowTpl");
    const open = field(el, "nick");
    open.textContent = r.nick || r.pid;
    open.dataset.pid = r.pid;
    field(el, "live").hidden = !r.live;
    field(el, "banned").hidden = !r.ban;
    setF(el, "kind", kindText(r.kind));
    setF(el, "place", placeOf(r));
    setF(el, "ip", r.ip);
    setF(el, "last", lastText(r));
    setF(el, "total", fmtDuration(r.totalMs));
    setF(el, "visits", r.visits);
    return el;
  }
  function visitEl(v){
    const el = clone("admVisitRowTpl");
    setF(el, "start", when(v.start));
    setF(el, "end", when(v.end));
    setF(el, "ms", fmtDuration(v.ms));
    setF(el, "place", placeOf(v));
    setF(el, "ip", v.ip);
    setF(el, "nick", v.nick);
    setF(el, "kind", kindText(v.kind));
    return el;
  }
  function banEl(b){
    const el = clone("admBanRowTpl");
    const who = [b.pid, b.ip].filter((s) => typeof s === "string" && s !== "").join(" · ");
    setF(el, "who", who);
    setF(el, "label", t(b.label.key, { until: when(b.label.until) }));
    const lift = field(el, "lift");
    if (!b.active){ lift.remove(); return el; }
    lift.dataset.id = b.id;
    lift.setAttribute("aria-label", t("admin.players.bans.liftFor", { who }));
    return el;
  }
  // the player whose open button has the focus (a repaint keeps it there)
  const tbody = field(root, "rows");
  const focusedPid = () => {
    const a = doc.activeElement;
    return a && a.closest && a.closest('[data-f="rows"]') === tbody ? a.dataset.pid : undefined;
  };

  return {
    paintStats(s){
      for (const k of ["now", "today", "week"]) setF(root, k, Number(s[k]) || 0);
      const cs = Array.isArray(s.countries) ? s.countries : [];
      setF(root, "countries", cs.length ? cs.map(([cc, n]) => String(cc) + " " + n).join(" · ") : t("admin.players.noCountries"));
    },
    paintLive(n){ setF(root, "liveCount", t("admin.players.liveCount", { n })); },
    // rows already sorted and filtered; sort marks its th; cut = the relay cut the list
    paintRows(rows, sort, cut){
      const pid = focusedPid();
      for (const th of root.querySelectorAll("thead th[data-col]")){
        if (th.getAttribute("data-col") === sort.key) th.setAttribute("aria-sort", DIR[sort.dir]);
        else th.removeAttribute("aria-sort");
      }
      tbody.replaceChildren(...rows.map(rowEl));
      setF(root, "count", t("admin.players.count", { n: rows.length }));
      field(root, "cut").hidden = !cut;
      if (pid === undefined) return;
      const again = [...tbody.querySelectorAll('[data-p="open"]')].find((b) => b.dataset.pid === pid);
      if (again) again.focus();
    },
    // one polite line per sort click (the table itself is not live)
    sorted(sort){ setF(root, "sorted", t("admin.players.sorted", { col: t(COL_KEY[sort.key]), dir: t(DIR_KEY[sort.dir]) })); },
    // bans: [{id, pid, ip, label: {key, until}, active}]
    paintBans(bans){ field(root, "bans").replaceChildren(...(bans.length ? bans.map(banEl) : [clone("admNoBansTpl")])); },
    openCard(r){
      if (dialog) dialog.remove();
      const d = clone("admPlayerCardTpl");
      setF(d, "nick", r.nick || r.pid);
      setF(d, "pid", r.pid);
      setF(d, "kind", kindText(r.kind));
      setF(d, "place", placeOf(r));
      setF(d, "ip", r.ip);
      setF(d, "first", when(r.first));
      setF(d, "last", lastText(r));
      setF(d, "total", fmtDuration(r.totalMs));
      setF(d, "visits", r.visits);
      d.querySelector('form[data-p="stop"]').dataset.pid = r.pid;
      d.addEventListener("close", () => {
        d.remove();
        if (dialog === d) dialog = null;
        cmd.closed();
      });
      dialog = d;
      root.appendChild(d);
      d.showModal();
    },
    // one more page of the card's visits; more = there is a next page
    addVisits(items, more){
      if (!dialog) return;
      field(dialog, "visitRows").append(...items.map(visitEl));
      field(dialog, "more").hidden = !more;
      field(dialog, "noVisits").hidden = field(dialog, "visitRows").children.length > 0 || more;
    },
    cardNote(key){ if (dialog) setF(dialog, "why", key ? t(key) : ""); },
    closeCard(){ if (dialog) dialog.close(); },
    // a logout: nothing of the last login stays on the page
    reset(){
      if (dialog) dialog.close();
      box.value = "";
      liveBox.checked = false;
      for (const f of ["now", "today", "week", "countries", "count", "liveCount", "sorted"]) setF(root, f, "");
      field(root, "cut").hidden = true;
      tbody.replaceChildren();
      field(root, "bans").replaceChildren();
    },
  };
}

export { createPlayersView };
