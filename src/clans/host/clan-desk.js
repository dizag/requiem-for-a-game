// clan-desk.js — the host side of the clans (design-clans.md): it keeps the
// state, runs each message through the rules, makes the wallet moves, saves
// through the store port and sends every player what concerns them. The same
// desk runs in the sandbox page (fake link) and, later, in the clans server.
//   deps = { store: {load, save}, cfg, now(), newId(), send(to, msg),
//            wallet: {balance(id), move(id, delta, why)},
//            stats: {delivered(id), deliveredTo(id, owners)} (packages a
//                   player delivered, all / to these owners' mazes; optional),
//            kits: {pieceOf(id, type), fits(id, type), busy(id), held(id),
//                   give(id, type), take(id, piece)} (the backpacks, for the
//                   clan's store; optional: no backpack holds anything) }
// Messages are handled one at a time, in the order they came.
import { applyClan } from "../logic/apply.js";
import { emptyClans, hello as seen } from "../logic/state.js";
import { clanMe, clanLog, clanList, membersOf } from "./clan-view.js";

// who must hear about one result: the sender, the touched players, the
// members of every clan it names, and any news' own `to`
function audience(s, by, r){
  const ids = new Set([by, ...r.touch]);
  for (const n of r.news){
    for (const id of n.to || membersOf(s, n.clan)) ids.add(id);
  }
  for (const c of r.chat) for (const id of membersOf(s, c.clan)) ids.add(id);
  ids.delete("relay");
  return ids;
}

function deliver(s, by, r, now, send, before, cfg, delivered, toward, held){
  const who = audience(s, by, r);
  for (const n of r.news){
    for (const id of n.to || membersOf(s, n.clan)) send(id, { t: "clanEvent", key: n.key, args: n.args });
  }
  for (const c of r.chat) for (const id of membersOf(s, c.clan)) send(id, { t: "clanChat", line: c.line });
  for (const id of who){
    send(id, clanMe(s, id, now, delivered, toward, held));
    const was = before.players[id] && before.players[id].clan;
    if (s.players[id] && s.players[id].clan !== was) send(id, clanLog(s, id));
    if (s.players[id]) send(id, clanList(s, id, cfg, delivered(id), toward));
  }
}

const NO_STATS = { delivered: () => 0, deliveredTo: () => 0 };
const NO_KITS = { pieceOf: () => null, fits: () => false, busy: () => false, held: () => [],
                  give: () => null, take: () => {} };
// a backpack move of the rules (act-store.js) -> the kits port
const KIT_MOVE = {
  true:  (kits, k) => kits.give(k.who, k.give),
  false: (kits, k) => kits.take(k.who, k.take),
};

export function createClanDesk({ store, cfg, now, newId, send, wallet, stats = NO_STATS, kits = NO_KITS }){
  const held = (id) => kits.held(id);
  const delivered = stats.delivered;
  const toward = stats.deliveredTo || NO_STATS.deliveredTo;
  let state = null;
  let line = Promise.resolve();
  const queue = (job) => (line = line.then(async () => {
    if (!state) state = (await store.load()) || emptyClans();
    return job();
  }));

  const hello = (id, nick) => queue(async () => {
    state = seen(state, id, nick);
    await store.save(state);
    send(id, clanMe(state, id, now(), delivered, toward, held));
    send(id, clanLog(state, id));
    send(id, clanList(state, id, cfg, delivered(id), toward));
  });

  // reads: answered to the asker only, the state does not change
  const READS = {
    clanFind: (id) => [clanMe(state, id, now(), delivered, toward, held), clanList(state, id, cfg, delivered(id), toward)],
  };

  const handle = (by, msg) => queue(async () => {
    if (READS[msg.t]){
      for (const m of READS[msg.t](by)) send(by, m);
      return;
    }
    const r = applyClan(state, by, msg, { now: now(), cfg, newId, balance: wallet.balance, delivered, deliveredTo: toward,
                                           pieceOf: (id, type) => kits.pieceOf(id, type),
                                           fits: (id, type) => kits.fits(id, type), busy: (id) => kits.busy(id) });
    if (!r.ok){
      if (by !== "relay") send(by, { t: "clanNo", key: r.key, args: r.args });
      return;
    }
    const before = state;
    state = r.state;
    for (const w of r.wallet) wallet.move(w.who, w.delta, w.why);
    for (const k of r.kit) KIT_MOVE[typeof k.give === "string"](kits, k);
    await store.save(state);
    deliver(state, by, r, now(), send, before, cfg, delivered, toward, held);
  });

  return { hello, handle };
}
