// act-apply.js — asking to join a clan picked from the list (owner
// 2026-12-09), and a leader or officer letting them in or refusing. Same
// shape as act-members.js: (state copy, sender, message, ctx, out) -> null
// or a refusal {key, args}.
import { clanOf } from "./state.js";
import { join } from "./join.js";

const no = (key, args = {}) => ({ key, args });

function apply(s, by, m, { now, cfg }, out){
  const c = s.clans[m.clan];
  if (!c) return no("clan.noSuchClan");
  if (c.applies.some((a) => a.id === by)) return no("clan.applied");
  if (c.members.length >= cfg.clan.maxMembers) return no("clan.full");
  if (c.applies.length >= cfg.clan.appliesMax) return no("clan.tooManyApplies");
  c.applies.push({ id: by, at: now, until: now + cfg.clan.applyTtlMs });
  out.touch.push(by);
  out.news.push({ clan: c.id, key: "clan.applyIn", args: { who: by } });
  return null;
}

// the sender's clan and the join ask of m.who in it (or a refusal)
function findApply(s, by, m){
  const c = clanOf(s, by);
  const a = c.applies.find((x) => x.id === m.who);
  return a ? { c, a } : { bad: no("clan.noApply") };
}

function applyOk(s, by, m, ctx, out){
  const { c, bad } = findApply(s, by, m);
  if (bad) return bad;
  if (s.players[m.who].clan) return no("clan.theyInClan");
  const why = join(s, c, m.who, ctx, out);
  return why ? no(why) : null;
}

function applyNo(s, by, m, ctx, out){
  const { c, a, bad } = findApply(s, by, m);
  if (bad) return bad;
  c.applies = c.applies.filter((x) => x !== a);
  out.touch.push(a.id);
  out.news.push({ clan: c.id, key: "clan.applyRefused", args: { who: a.id } });
  out.news.push({ clan: null, key: "clan.youRefused", args: { tag: c.tag }, to: [a.id] });
  return null;
}

export const APPLY = { clanApply: apply, clanApplyOk: applyOk, clanApplyNo: applyNo };
