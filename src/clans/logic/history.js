// history.js — each player's clan history (owner 2026-12-09: „история на
// играча в кои кланове е бил“): one line per clan they left, newest first,
// the last cfg.clan.historyKeep kept. The tag and name are copied as they
// were, so a line stays readable after the clan is disbanded.
//   how: "left" | "kicked" | "disbanded"
export function remember(s, id, c, how, { now, cfg }){
  const m = c.members.find((x) => x.id === id);
  const line = { clan: c.id, tag: c.tag, name: c.name, from: m ? m.joinedAt : now, to: now, how };
  const p = s.players[id];
  p.history = [line, ...(p.history || [])].slice(0, cfg.clan.historyKeep);
}

export const historyOf = (s, id) => (s.players[id] && s.players[id].history) || [];
