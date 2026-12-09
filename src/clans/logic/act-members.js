// act-members.js — who is in a clan: invite, accept, decline, leave, kick.
// Same shape as act-life.js: (state copy, sender, message, ctx, out) ->
// null or a refusal {key, args}.
import { clanOf, memberOf } from "./state.js";
import { mayKick } from "./rights.js";

const no = (key, args = {}) => ({ key, args });

function invite(s, by, m, { now, cfg }, out){
  const c = clanOf(s, by);
  const who = s.players[m.who];
  if (!who) return no("clan.noPlayer");
  if (who.clan) return no("clan.theyInClan");
  if (c.members.length >= cfg.clan.maxMembers) return no("clan.full");
  const others = c.invites.filter((i) => i.id !== m.who);
  if (others.length >= cfg.clan.invitesMax) return no("clan.tooManyInvites");
  c.invites = [...others, { id: m.who, by, until: now + cfg.clan.inviteTtlMs }];
  out.touch.push(m.who);
  out.news.push({ clan: c.id, key: "clan.invited", args: { who: m.who } });
  return null;
}

function accept(s, by, m, { now, cfg }, out){
  const c = s.clans[m.clan];
  if (!c || !c.invites.some((i) => i.id === by)) return no("clan.noInvite");
  if (c.members.length >= cfg.clan.maxMembers) return no("clan.full");
  const left = s.players[by].leftAt;
  if (left !== null && now - left < cfg.clan.rejoinCoolMs) return no("clan.cool");
  for (const other of Object.values(s.clans)) other.invites = other.invites.filter((i) => i.id !== by);
  c.members.push({ id: by, role: "member", joinedAt: now });
  s.players[by].clan = c.id;
  out.news.push({ clan: c.id, key: "clan.joined", args: { who: by } });
  return null;
}

function decline(s, by, m, ctx, out){
  const c = s.clans[m.clan];
  if (!c || !c.invites.some((i) => i.id === by)) return no("clan.noInvite");
  c.invites = c.invites.filter((i) => i.id !== by);
  out.touch.push(by);
  out.news.push({ clan: c.id, key: "clan.declined", args: { who: by } });
  return null;
}

// the oldest officer, else the oldest member (members are kept in join order)
const heir = (c) => c.members.find((x) => x.role === "officer") || c.members[0];

// take `id` out of their clan; the leader's place passes on; the last one
// out disbands it
function drop(s, c, id, now, out){
  const was = memberOf(c, id);
  c.members = c.members.filter((x) => x.id !== id);
  c.asks = c.asks.filter((a) => a.by !== id);
  s.players[id].clan = null;
  s.players[id].leftAt = now;
  out.touch.push(id);
  if (!c.members.length){
    delete s.clans[c.id];
    delete s.chat[c.id];
    return;
  }
  if (was.role === "leader"){
    const next = heir(c);
    next.role = "leader";
    out.news.push({ clan: c.id, key: "clan.newLeader", args: { who: next.id } });
  }
}

function leave(s, by, m, { now }, out){
  const c = clanOf(s, by);
  out.news.push({ clan: c.id, key: "clan.left", args: { who: by } });
  drop(s, c, by, now, out);
  return null;
}

function kick(s, by, m, { now }, out){
  const c = clanOf(s, by);
  const who = memberOf(c, m.who);
  if (!who) return no("clan.notMember");
  if (!mayKick(memberOf(c, by).role, who.role)) return no("clan.noRight");
  out.news.push({ clan: c.id, key: "clan.kicked", args: { who: who.id } });
  out.news.push({ clan: null, key: "clan.youKicked", args: { tag: c.tag }, to: [who.id] });
  drop(s, c, who.id, now, out);
  return null;
}

export const MEMBERS = { clanInvite: invite, clanAccept: accept, clanDecline: decline, clanLeave: leave, clanKick: kick };
