// act-apply.js — asking to join a clan picked from the list (owner
// 2026-12-09), a member recommending the asker, and a leader or officer
// letting them in (paying the entry fee into the vault) or refusing. The
// clan's terms are in terms.js. Same shape as act-members.js: (state copy,
// sender, message, ctx, out) -> null or a refusal {key, args}.
import { clanOf, book } from "./state.js";
import { join } from "./join.js";
import { askBlock, okBlock } from "./terms.js";

const no = (key, args = {}) => ({ key, args });

function apply(s, by, m, ctx, out){
  const { now, cfg } = ctx;
  const c = s.clans[m.clan];
  if (!c) return no("clan.noSuchClan");
  if (c.applies.some((a) => a.id === by)) return no("clan.applied");
  if (c.members.length >= cfg.clan.maxMembers) return no("clan.full");
  if (c.applies.length >= cfg.clan.appliesMax) return no("clan.tooManyApplies");
  const block = askBlock(c.terms, by, ctx, c.members.map((x) => x.id));
  if (block) return block;
  c.applies.push({ id: by, at: now, until: now + cfg.clan.applyTtlMs, vouches: [] });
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

// the entry fee: from the new member's wallet into the vault
function entry(c, id, ctx, out){
  const n = c.terms.fee;
  if (!n) return;
  c.vault.points += n;
  book(c, { delta: n, why: "entry", by: id, at: ctx.now }, ctx.cfg.clan.ledgerKeep);
  out.wallet.push({ who: id, delta: -n, why: "clanEntry" });
  out.news.push({ clan: c.id, key: "clan.entryPaid", args: { who: id, n } });
}

function applyOk(s, by, m, ctx, out){
  const { c, a, bad } = findApply(s, by, m);
  if (bad) return bad;
  if (s.players[m.who].clan) return no("clan.theyInClan");
  const block = okBlock(c.terms, a, ctx);
  if (block) return no(block);
  const why = join(s, c, m.who, ctx, out);
  if (why) return no(why);
  entry(c, m.who, ctx, out);
  return null;
}

// a member recommends an asker (when the clan wants a recommendation)
function vouch(s, by, m, ctx, out){
  const { c, a, bad } = findApply(s, by, m);
  if (bad) return bad;
  if (!c.terms.vouch) return no("clan.noVouch");
  a.vouches = a.vouches || [];
  if (a.vouches.includes(by)) return no("clan.vouched");
  a.vouches.push(by);
  out.news.push({ clan: c.id, key: "clan.vouchFor", args: { who: by, whom: a.id } });
  return null;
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

export const APPLY = { clanApply: apply, clanApplyOk: applyOk, clanApplyNo: applyNo, clanVouch: vouch };
