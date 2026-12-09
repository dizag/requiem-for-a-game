// state.js — the clans state and small read helpers. Plain data, safe to save
// as JSON: { clans: {id: Clan}, players: {id: {nick, clan, leftAt, lastSay}},
// chat: {clanId: [ChatLine]} } (docs/wiki/design-clans.md, „Данни“).

import { noTerms } from "./terms.js";

export const emptyClans = () => ({ clans: {}, players: {}, chat: {} });

// a player is seen: known from now on, with their current nick
export function hello(s, id, nick){
  const old = s.players[id] || { clan: null, leftAt: null, lastSay: null, history: [] };
  return { ...s, players: { ...s.players, [id]: { ...old, nick } } };
}

export const clanOf = (s, id) => {
  const p = s.players[id];
  return p && p.clan ? s.clans[p.clan] : null;
};

export const memberOf = (clan, id) => clan && clan.members.find((m) => m.id === id);

// the sender's role: "relay", "none" (no clan) or their role in the clan
export function roleOf(s, by){
  if (by === "relay") return "relay";
  const m = memberOf(clanOf(s, by), by);
  return m ? m.role : "none";
}

// drop invites, asks, join asks and item asks whose time ran out (an item
// ask also when its asker left; a clan saved before join asks, terms or the
// store existed gets the empty ones)
export function prune(s, now){
  for (const c of Object.values(s.clans)){
    c.terms = c.terms || noTerms();
    c.invites = c.invites.filter((i) => i.until > now);
    c.asks = c.asks.filter((a) => a.until > now);
    c.applies = (c.applies || []).filter((a) => a.until > now);
    c.store = c.store || [];
    c.itemAsks = (c.itemAsks || []).filter((a) => a.until > now && memberOf(c, a.by));
  }
  return s;
}

// a ledger line, keeping the last `keep`
export function book(clan, line, keep){
  clan.vault.ledger = [line, ...clan.vault.ledger].slice(0, keep);
}
