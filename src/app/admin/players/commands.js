// src/app/admin/players/commands.js — players-admin Task 11: the Players
// tab's controller. PlayersCommands({send, now, confirm, hidden}) -> an object that
//   sends:   refresh(q), visits(pid, before), ban(pid, scope, days), unban(id)
//            (the Task 10 admin messages, on the admin socket's send);
//   hears:   onMsg(m) — a table by m.t (adminPlayers / adminVisits /
//            adminBan / adminUnban); any other type is ignored;
//   serves the view (bind(view) first): sort(key), filter(q), liveOnly(on), search(q),
//            open(pid) (asks the first visits page), more(), stop({pid, scope,
//            days}), closed(), and the page's timer tick() (no refresh while
//            the card is open or the page is hidden) and reset() (a logout).
// Ports: confirm({who, scope, length}, go) — the page asks the owner (the
// scope and length are text keys) and calls go() on yes; a stop throws the
// player out of a live room, which cannot be undone. hidden() — the page
// is not seen (no timer refresh then).
// It keeps the last rows and bans, the search text, the sort and the open
// card ({pid, who, next, asking, stopping}); the view only paints what it is given.
import { sortRows, nextSort, filterRows, liveRows, liveCount, banLabel, banActive, SORT0 } from "./model.js";

// a refused ban's why -> its text key (an unknown why reads as bad)
const WHY = Object.freeze({
  bad: "admin.players.why.bad",
  noPlayer: "admin.players.why.noPlayer",
  noIp: "admin.players.why.noIp",
});
const whyKey = (why) => (typeof why === "string" && Object.hasOwn(WHY, why) ? WHY[why] : WHY.bad);
const list = (v) => (Array.isArray(v) ? v : []);
const START = undefined;   // the card's first page: no cursor yet
// the Stop form's choices -> the confirm's text keys (anything else is not asked)
const SCOPE_KEY = Object.freeze({ player: "admin.players.stop.player", playerIp: "admin.players.stop.playerIp" });
const DAYS_KEY = Object.freeze({ 1: "admin.players.stop.day", 7: "admin.players.stop.week", 0: "admin.players.stop.forever" });

function PlayersCommands({ send, now = Date.now, confirm = (what, go) => go(), hidden = () => false }){
  let view = null;
  let rows = [], bans = [], more = false, q = "", sort = SORT0, card = null, liveOnly = false;
  let seen = "";            // the last adminPlayers as received: the same list again paints nothing

  const shown = () => sortRows(liveRows(filterRows(rows, q), liveOnly), sort.key, sort.dir);
  const paint = () => view.paintRows(shown(), sort, more);
  const labelled = (b) => ({ ...b, label: banLabel(b), active: banActive(b, now()) });

  const ON = Object.freeze({
    adminPlayers(m){
      const sig = JSON.stringify([m.stats, m.rows, m.bans, m.more]);
      if (sig === seen) return;
      seen = sig;
      rows = list(m.rows); bans = list(m.bans); more = m.more === true;
      view.paintStats(m.stats || {});
      paint();
      view.paintLive(liveCount(rows));
      view.paintBans(bans.map(labelled));
    },
    adminVisits(m){
      if (!card || m.pid !== card.pid) return;
      card.next = typeof m.next === "string" ? m.next : null;
      card.asking = false;
      view.addVisits(list(m.items), card.next !== null);
    },
    adminBan(m){
      if (!card) return;
      card.stopping = false;
      if (m.ok === true) view.closeCard();
      else view.cardNote(whyKey(m.why));
    },
    // the relay follows it with a fresh adminPlayers: nothing to do here
    adminUnban(){},
  });

  const self = {
    bind(v){ view = v; },
    refresh(qq = q){ send(qq ? { t: "adminPlayers", q: qq } : { t: "adminPlayers" }); },
    visits(pid, before){ send(before === START ? { t: "adminVisits", pid } : { t: "adminVisits", pid, before }); },
    ban(pid, scope, days){ send({ t: "adminBan", pid, scope, days }); },
    unban(id){ send({ t: "adminUnban", id }); },
    onMsg(m){ if (m && typeof m.t === "string" && Object.hasOwn(ON, m.t)) ON[m.t](m); },

    // the page's timer: no refresh while the card is open (it would repaint under it)
    tick(){ if (!card && !hidden()) self.refresh(); },
    sort(key){ sort = nextSort(sort, key); paint(); view.sorted(sort); },
    filter(text){ q = String(text ?? "").trim(); paint(); },
    liveOnly(on){ liveOnly = on === true; paint(); },
    search(text){ self.filter(text); self.refresh(); },
    open(pid){
      const row = rows.find((r) => r.pid === pid);
      if (!row) return;
      card = { pid, who: row.nick || pid, next: START, asking: false, stopping: false };
      view.openCard(row);
      self.more();
    },
    more(){
      if (!card || card.next === null || card.asking) return;
      card.asking = true;
      self.visits(card.pid, card.next);
    },
    // STOP: the owner says yes first; then one adminBan until the relay answers
    stop({ pid, scope, days }){
      if (!card || card.pid !== pid || card.stopping) return;
      if (!Object.hasOwn(SCOPE_KEY, scope) || !Object.hasOwn(DAYS_KEY, days)) return;
      const asked = card;
      confirm({ who: asked.who, scope: SCOPE_KEY[scope], length: DAYS_KEY[days] }, () => {
        if (card !== asked || asked.stopping) return;
        asked.stopping = true;
        self.ban(pid, scope, days);
      });
    },
    closed(){ card = null; },
    reset(){
      rows = []; bans = []; more = false; q = ""; liveOnly = false; sort = SORT0; card = null; seen = "";
      if (view) view.reset();
    },
  };
  return self;
}

export { PlayersCommands };
