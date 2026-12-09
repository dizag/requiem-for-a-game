// clan-view.js — what one player is sent about clans (design-clans.md,
// „Сървър → страница“): their clan (or null), the invites to them that are
// still open, and the nicks of everyone those name. Pure.
import { clanOf } from "../logic/state.js";
import { historyOf } from "../logic/history.js";

function openInvites(s, id, now){
  return Object.values(s.clans).flatMap((c) => c.invites
    .filter((i) => i.id === id && i.until > now)
    .map((i) => ({ clan: c.id, name: c.name, tag: c.tag, frame: c.frame, by: i.by, until: i.until })));
}

function nicksFor(s, clan, invites){
  const ids = new Set([
    ...(clan ? clan.members.map((m) => m.id) : []),
    ...(clan ? clan.invites.map((i) => i.id) : []),
    ...(clan ? clan.applies.map((a) => a.id) : []),
    ...invites.map((i) => i.by),
  ]);
  return Object.fromEntries([...ids].filter((id) => s.players[id]).map((id) => [id, s.players[id].nick]));
}

const NONE = () => 0;
const EMPTY = () => [];
const idsOf = (c) => c.members.map((m) => m.id);

// for each player asking to join this clan: their packages (all, and the
// trial ones to this clan's mazes) and clan history
const askersOf = (s, clan, delivered, toward) => Object.fromEntries((clan ? clan.applies : [])
  .map((a) => [a.id, { delivered: delivered(a.id), trial: toward(a.id, idsOf(clan)), history: historyOf(s, a.id) }]));

// `delivered(id)` = packages that player delivered in the game;
// `toward(id, owners)` = those delivered to mazes of these owners;
// `held(id)` = the player's own backpack [{type, count}] (what they may put
// into the clan's store)
export function clanMe(s, id, now, delivered = NONE, toward = NONE, held = EMPTY){
  const c = clanOf(s, id);
  const clan = c ? { ...c, invites: c.invites.filter((i) => i.until > now), asks: c.asks.filter((a) => a.until > now),
    applies: (c.applies || []).filter((a) => a.until > now),
    store: c.store || [], itemAsks: (c.itemAsks || []).filter((a) => a.until > now) } : null;
  const invites = openInvites(s, id, now);
  const vouchers = clan ? clan.applies.flatMap((a) => a.vouches || []) : [];
  const nicks = nicksFor(s, clan, invites);
  for (const v of vouchers) if (s.players[v]) nicks[v] = s.players[v].nick;
  return { t: "clanMe", clan, invites, nicks, history: historyOf(s, id), askers: askersOf(s, clan, delivered, toward), kit: held(id) };
}

export function clanLog(s, id){
  const c = clanOf(s, id);
  return { t: "clanLog", lines: c ? s.chat[c.id] || [] : [] };
}

// every clan, for a player picking one to ask to join: the biggest first,
// then the oldest; `applied` = this player already asked to join it; `terms`
// = what the clan asks; `delivered` = this player's delivered packages;
// `trial` = those this player delivered to the clan's members' mazes
export function clanList(s, id, cfg = null, delivered = 0, toward = NONE){
  const max = cfg ? cfg.clan.maxMembers : null;
  const clans = Object.values(s.clans)
    .sort((a, b) => b.members.length - a.members.length || a.createdAt - b.createdAt)
    .map((c) => ({
      id: c.id, tag: c.tag, name: c.name, frame: c.frame, notice: c.notice,
      members: c.members.length, max,
      applied: (c.applies || []).some((a) => a.id === id),
      terms: c.terms || { fee: 0, vouch: false, deliveries: 0, trial: 0 },
      trial: toward(id, idsOf(c)),
    }));
  return { t: "clanList", clans, delivered };
}

export const membersOf = (s, clanId) => (s.clans[clanId] ? s.clans[clanId].members.map((m) => m.id) : []);
