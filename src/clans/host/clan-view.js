// clan-view.js — what one player is sent about clans (design-clans.md,
// „Сървър → страница“): their clan (or null), the invites to them that are
// still open, and the nicks of everyone those name. Pure.
import { clanOf } from "../logic/state.js";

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

export function clanMe(s, id, now){
  const c = clanOf(s, id);
  const clan = c ? { ...c, invites: c.invites.filter((i) => i.until > now), asks: c.asks.filter((a) => a.until > now),
    applies: (c.applies || []).filter((a) => a.until > now) } : null;
  const invites = openInvites(s, id, now);
  return { t: "clanMe", clan, invites, nicks: nicksFor(s, clan, invites) };
}

export function clanLog(s, id){
  const c = clanOf(s, id);
  return { t: "clanLog", lines: c ? s.chat[c.id] || [] : [] };
}

// every clan, for a player picking one to ask to join: the biggest first,
// then the oldest; `applied` = this player already asked to join it
export function clanList(s, id, cfg = null){
  const max = cfg ? cfg.clan.maxMembers : null;
  const clans = Object.values(s.clans)
    .sort((a, b) => b.members.length - a.members.length || a.createdAt - b.createdAt)
    .map((c) => ({
      id: c.id, tag: c.tag, name: c.name, frame: c.frame, notice: c.notice,
      members: c.members.length, max,
      applied: (c.applies || []).some((a) => a.id === id),
    }));
  return { t: "clanList", clans };
}

export const membersOf = (s, clanId) => (s.clans[clanId] ? s.clans[clanId].members.map((m) => m.id) : []);
