// model.js — the sandbox page's model: what one made-up player knows (the
// last clanMe, the chat, a feed of news and refusals) and what their screen
// shows. Pure: receive() folds one server message in, screen() reads it.
import { may, mayKick, RIGHTS } from "../logic/rights.js";

export const newPlayer = () => ({ me: null, lines: [], feed: [], nicks: {}, list: [], delivered: 0, points: 0 });

const note = (kind) => (p, m, cfg) => {
  p.feed = [{ kind, key: m.key, args: m.args || {} }, ...p.feed].slice(0, cfg.sandbox.feedKeep);
};

// server message -> how it changes what the player knows
const ON = {
  clanMe:    (p, m) => { p.me = m; Object.assign(p.nicks, m.nicks); },
  clanLog:   (p, m) => { p.lines = m.lines; },
  clanList:  (p, m) => { p.list = m.clans; p.delivered = m.delivered || 0; p.points = m.points || 0; },
  clanChat:  (p, m, cfg) => { p.lines = [...p.lines, m.line].slice(-cfg.chat.keep); },
  clanEvent: note("event"),
  clanNo:    note("no"),
};

export function receive(p, msg, cfg){
  const on = ON[msg.t];
  if (on) on(p, msg, cfg);
  return p;
}

const sandboxOf = (cfg, id) => cfg.sandbox.players.find((x) => x.id === id) || { id, nick: id, color: "#cfe0ff" };
const nickOf = (p, cfg, id) => p.nicks[id] || sandboxOf(cfg, id).nick;

// one line of a clan history, ready to show
const histLine = (h) => ({ tag: h.tag, name: h.name, from: h.from, to: h.to, how: h.how });

// one join ask as the clan sees it: who recommended them, their packages and
// clan history, and whether I may still recommend them
function asker(p, cfg, me, c, a){
  const info = (p.me.askers || {})[a.id] || { delivered: 0, trial: 0, history: [] };
  const vouches = a.vouches || [];
  return {
    id: a.id, who: nickOf(p, cfg, a.id), color: sandboxOf(cfg, a.id).color,
    vouch: c.terms.vouch, vouchedBy: vouches.map((v) => nickOf(p, cfg, v)),
    canVouch: c.terms.vouch && !vouches.includes(me),
    delivered: info.delivered, trial: info.trial || 0, trialOn: !!c.terms.trial, history: info.history.map(histLine),
  };
}

// one clan in the list, with why this player may not ask yet (or null)
// what the player still lacks to ask a clan; nothing once they are in one
function listItem(c, delivered, wallet, inClan){
  const t = c.terms;
  const trial = c.trial || 0;
  const short = inClan ? null : t.deliveries > delivered ? { key: "clans.shortDeliveries", n: t.deliveries - delivered }
    : t.trial > trial ? { key: "clans.shortTrial", n: t.trial - trial }
    : t.fee > wallet ? { key: "clans.shortFee", n: t.fee } : null;
  return { ...c, short };
}

// what the leader / an officer may do to one member's row
function rowCan(myRole, me, row){
  const lead = myRole === "leader" && row.id !== me;
  return {
    makeOfficer: lead && row.role === "member",
    makeMember:  lead && row.role === "officer",
    handLead:    lead,
    kick:        row.id !== me && mayKick(myRole, row.role),
  };
}

// the store's rows: who put each piece in, and whether I take it directly
// or may still ask for it (open asks under asksMax)
function storeOf(p, id, cfg, myRole, c){
  const asks = c.itemAsks || [];
  const mine = asks.filter((a) => a.by === id).length;
  const canAsk = may(myRole, "clanStoreAsk") && mine < cfg.clan.asksMax;
  return (c.store || []).map((it) => ({
    id: it.item, type: it.type, by: nickOf(p, cfg, it.by),
    can: { storeTake: may(myRole, "clanStoreTake"), storeAsk: canAsk },
  }));
}

function clanScreen(p, id, cfg, myRole, roster){
  const c = p.me.clan;
  const members = c.members.map((m) => ({
    id: m.id, nick: nickOf(p, cfg, m.id), color: sandboxOf(cfg, m.id).color, role: m.role,
    can: rowCan(myRole, id, m),
  }));
  const inClan = new Set([...c.members.map((m) => m.id), ...c.invites.map((i) => i.id)]);
  return {
    id: c.id, name: c.name, tag: c.tag, frame: c.frame, notice: c.notice,
    vault: c.vault.points, members,
    asks: c.asks.map((a) => ({ id: a.ask, who: nickOf(p, cfg, a.by), n: a.n })),
    applies: (c.applies || []).map((a) => asker(p, cfg, id, c, a)),
    store: storeOf(p, id, cfg, myRole, c), storeMax: cfg.clan.storeMax,
    itemAsks: (c.itemAsks || []).map((a) => ({ id: a.ask, who: nickOf(p, cfg, a.by), type: a.type })),
    terms: { fee: 0, vouch: false, deliveries: 0, trial: 0, ...c.terms },
    pending: c.invites.map((i) => nickOf(p, cfg, i.id)),
    others: roster.filter((x) => !inClan.has(x.id)).map((x) => ({ value: x.id, label: x.nick })),
    frames: cfg.clan.frames.map((f) => ({ value: f, label: f, on: f === c.frame })),
  };
}

// a news / refusal line with player ids turned into nicks
const NICK_ARGS = ["who", "whom"];
const feedLine = (p, cfg) => (f) => ({
  ...f, args: { ...f.args, ...Object.fromEntries(NICK_ARGS.filter((k) => f.args[k]).map((k) => [k, nickOf(p, cfg, f.args[k])])) },
});

// roster: the players one may invite (the sandbox's made-up ones; live: none)
export function screen(p, id, cfg, wallet, roster = cfg.sandbox.players){
  const c = p.me && p.me.clan;
  const myRole = c ? c.members.find((m) => m.id === id).role : "none";
  return {
    wallet,
    role: myRole,
    allowed: new Set(Object.keys(RIGHTS).filter((t) => may(myRole, t))),
    invites: p.me ? p.me.invites.map((i) => ({ id: i.clan, tag: i.tag, name: i.name, frame: i.frame })) : [],
    clan: c ? clanScreen(p, id, cfg, myRole, roster) : null,
    list: p.list.map((x) => listItem(x, p.delivered, wallet, !!c)),
    delivered: p.delivered,
    kit: (p.me && p.me.kit) || [],
    history: (p.me ? p.me.history || [] : []).map(histLine),
    lines: p.lines.map((l) => ({ at: l.at, nick: nickOf(p, cfg, l.id), color: sandboxOf(cfg, l.id).color, text: l.text })),
    feed: p.feed.map(feedLine(p, cfg)),
  };
}
