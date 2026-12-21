// src/app/admin/players/commands.js — players-admin Task 11: the Players
// tab's controller. PlayersCommands({send, now}) -> an object that
//   sends:   refresh(q), visits(pid, before), ban(pid, scope, days), unban(id)
//            (the Task 10 admin messages, on the admin socket's send);
//   hears:   onMsg(m) — a table by m.t (adminPlayers / adminVisits /
//            adminBan / adminUnban); any other type is ignored;
//   serves the view (bind(view) first): sort(key), filter(q), search(q),
//            open(pid), more(), stop({pid, scope, days}), closed(), and the
//            page's timer tick() (no refresh while the card is open) and
//            reset() (a logout).
// It keeps the last rows and bans, the search text, the sort and the open
// card ({pid, next, asking}); the view only paints what it is given.
import { sortRows, nextSort, filterRows, banLabel, banActive, SORT0 } from "./model.js";

// a refused ban's why -> its text key (an unknown why reads as bad)
const WHY = Object.freeze({
  bad: "admin.players.why.bad",
  noPlayer: "admin.players.why.noPlayer",
  noIp: "admin.players.why.noIp",
});
const whyKey = (why) => (typeof why === "string" && Object.hasOwn(WHY, why) ? WHY[why] : WHY.bad);
const list = (v) => (Array.isArray(v) ? v : []);
const START = undefined;   // the card's first page: no cursor yet

function PlayersCommands({ send, now = Date.now }){
  let view = null;
  let rows = [], bans = [], more = false, q = "", sort = SORT0, card = null;
  let seen = "";            // the last adminPlayers as received: the same list again paints nothing

  const paint = () => view.paintRows(sortRows(filterRows(rows, q), sort.key, sort.dir), sort, more);
  const labelled = (b) => ({ ...b, label: banLabel(b), active: banActive(b, now()) });

  const ON = Object.freeze({
    adminPlayers(m){
      const sig = JSON.stringify([m.stats, m.rows, m.bans, m.more]);
      if (sig === seen) return;
      seen = sig;
      rows = list(m.rows); bans = list(m.bans); more = m.more === true;
      view.paintStats(m.stats || {});
      paint();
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
    tick(){ if (!card) self.refresh(); },
    sort(key){ sort = nextSort(sort, key); paint(); view.sorted(sort); },
    filter(text){ q = String(text ?? "").trim(); paint(); },
    search(text){ self.filter(text); self.refresh(); },
    open(pid){
      const row = rows.find((r) => r.pid === pid);
      if (!row) return;
      card = { pid, next: START, asking: false };
      view.openCard(row);
    },
    more(){
      if (!card || card.next === null || card.asking) return;
      card.asking = true;
      self.visits(card.pid, card.next);
    },
    stop({ pid, scope, days }){ self.ban(pid, scope, days); },
    closed(){ card = null; },
    reset(){
      rows = []; bans = []; more = false; q = ""; sort = SORT0; card = null; seen = "";
      if (view) view.reset();
    },
  };
  return self;
}

export { PlayersCommands };
