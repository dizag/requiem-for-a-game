// act-move.js — a guest who logs in keeps their clan (design-clans.md). The
// relay sends clanMove {from, to}: the guest's pseudonym becomes the
// account's everywhere in the clans. When both are in a clan the account
// wins (as with the home, login spec D2): the guest leaves theirs first.
import { clanOf } from "./state.js";
import { MEMBERS } from "./act-members.js";

// each place in a clan that names a player, and the field that names them
const NAMED = [
  ["members", "id"], ["invites", "id"], ["invites", "by"], ["asks", "by"],
  ["applies", "id"], ["store", "by"], ["itemAsks", "by"],
];

// the first of a list's rows per player wins (an invite or a join ask the
// account already had keeps the account's)
function once(rows, key){
  const seen = new Set();
  return rows.filter((r) => !seen.has(r[key]) && seen.add(r[key]));
}

function renameClan(c, from, to){
  const re = (v) => (v === from ? to : v);
  for (const [list, key] of NAMED) for (const row of c[list] || []) row[key] = re(row[key]);
  for (const a of c.applies || []) a.vouches = (a.vouches || []).map(re);
  for (const l of c.vault.ledger) l.by = re(l.by);
  c.invites = once(c.invites, "id");
  c.applies = once(c.applies || [], "id");
}

const newest = (a, b) => b.to - a.to;
const later = (a, b) => (a === null ? b : b === null ? a : Math.max(a, b));

// the account's player record after the move
function joined(g, a, cfg){
  if (!a) return { ...g };
  return {
    ...a,
    nick: a.nick || g.nick,
    clan: a.clan || g.clan,
    leftAt: later(a.leftAt, g.leftAt),
    history: [...(a.history || []), ...(g.history || [])].sort(newest).slice(0, cfg.clan.historyKeep),
  };
}

function move(s, by, m, ctx, out){
  const { from, to } = m;
  if (!s.players[from] || !to || from === to) return null;
  if (clanOf(s, from) && s.players[to] && clanOf(s, to)) MEMBERS.clanLeave(s, from, {}, ctx, out);
  for (const c of Object.values(s.clans)) renameClan(c, from, to);
  for (const lines of Object.values(s.chat)) for (const l of lines) if (l.id === from) l.id = to;
  s.players[to] = joined(s.players[from], s.players[to], ctx.cfg);
  delete s.players[from];
  out.touch = out.touch.filter((id) => id !== from);
  out.touch.push(to);
  for (const n of out.news) if (n.args && n.args.who === from) n.args.who = to;
  return null;
}

export const MOVE = { clanMove: move };
