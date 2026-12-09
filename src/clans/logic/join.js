// join.js — one player enters a clan, by an accepted invite or an approved
// join ask: the clan must have room and the player must not have left a clan
// too lately; then every other invite and join ask of theirs goes.
// Returns null when done or the refusal key.
export function join(s, c, id, { now, cfg }, out){
  if (c.members.length >= cfg.clan.maxMembers) return "clan.full";
  const left = s.players[id].leftAt;
  if (left !== null && now - left < cfg.clan.rejoinCoolMs) return "clan.cool";
  for (const other of Object.values(s.clans)){
    other.invites = other.invites.filter((i) => i.id !== id);
    other.applies = other.applies.filter((a) => a.id !== id);
  }
  c.members.push({ id, role: "member", joinedAt: now });
  s.players[id].clan = c.id;
  out.touch.push(id);
  out.news.push({ clan: c.id, key: "clan.joined", args: { who: id } });
  return null;
}
