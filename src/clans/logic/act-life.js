// act-life.js — a clan's life: found, edit, hand over the lead, change a
// role, disband. Each action gets a copy of the state it may change, the
// sender, the message, ctx {now, cfg, newId} and `out` (what to tell whom);
// it returns null when done or a refusal {key, args}.
import { clanOf, memberOf } from "./state.js";
import { badName, badTag, tagTaken, badFrame, freeFrame } from "./checks.js";
import { ROLES } from "./rights.js";

const no = (key, args = {}) => ({ key, args });

function create(s, by, m, { now, cfg, newId }, out){
  const bad = badName(m.name, cfg) || badTag(m.tag, cfg);
  if (bad) return no(bad);
  if (tagTaken(s, m.tag)) return no("clan.tagTaken");
  const frame = freeFrame(s, cfg);
  if (!frame) return no("clan.noFrame");
  const id = newId();
  s.clans[id] = {
    id, name: m.name.trim(), tag: m.tag.trim().toUpperCase(), frame, createdAt: now,
    members: [{ id: by, role: "leader", joinedAt: now }],
    invites: [], applies: [], asks: [], vault: { points: 0, ledger: [] }, notice: "",
  };
  s.players[by].clan = id;
  out.news.push({ clan: id, key: "clan.founded", args: { tag: s.clans[id].tag } });
  return null;
}

// a field the leader may change -> its check (null = fine)
const EDITS = {
  name:   (s, v, cfg) => badName(v, cfg),
  tag:    (s, v, cfg, id) => badTag(v, cfg) || (tagTaken(s, v, id) ? "clan.tagTaken" : null),
  notice: (s, v, cfg) => (typeof v === "string" && v.length <= cfg.clan.noticeMax ? null : "clan.badNotice"),
  frame:  (s, v, cfg, id) => badFrame(s, v, cfg, id),
};
const TIDY = { name: (v) => v.trim(), tag: (v) => v.trim().toUpperCase(), notice: (v) => v.trim(), frame: (v) => v };

function edit(s, by, m, { cfg }, out){
  const c = clanOf(s, by);
  const keys = Object.keys(EDITS).filter((k) => k in m);
  for (const k of keys){
    const bad = EDITS[k](s, m[k], cfg, c.id);
    if (bad) return no(bad);
  }
  for (const k of keys) c[k] = TIDY[k](m[k]);
  out.news.push({ clan: c.id, key: "clan.edited", args: {} });
  return null;
}

function disband(s, by, m, ctx, out){
  const c = clanOf(s, by);
  for (const mem of c.members){
    s.players[mem.id].clan = null;
    s.players[mem.id].leftAt = ctx.now;
    out.touch.push(mem.id);
  }
  for (const i of c.invites) out.touch.push(i.id);
  for (const a of c.applies) out.touch.push(a.id);
  out.news.push({ clan: null, key: "clan.disbanded", args: { tag: c.tag }, to: c.members.map((x) => x.id) });
  delete s.clans[c.id];
  delete s.chat[c.id];
  return null;
}

function lead(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const to = memberOf(c, m.who);
  if (!to || to.id === by) return no("clan.notMember");
  memberOf(c, by).role = "officer";
  to.role = "leader";
  out.news.push({ clan: c.id, key: "clan.newLeader", args: { who: to.id } });
  return null;
}

function role(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const who = memberOf(c, m.who);
  if (!who || who.id === by) return no("clan.notMember");
  if (!ROLES.includes(m.role) || m.role === "leader") return no("clan.badRole");
  who.role = m.role;
  out.news.push({ clan: c.id, key: "clan.roleSet", args: { who: who.id, role: m.role } });
  return null;
}

export const LIFE = { clanCreate: create, clanEdit: edit, clanDisband: disband, clanLead: lead, clanRole: role };
