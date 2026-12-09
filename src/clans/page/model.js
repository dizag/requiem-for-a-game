// model.js — the sandbox page's model: what one made-up player knows (the
// last clanMe, the chat, a feed of news and refusals) and what their screen
// shows. Pure: receive() folds one server message in, screen() reads it.
import { may, mayKick, RIGHTS } from "../logic/rights.js";

export const newPlayer = () => ({ me: null, lines: [], feed: [], nicks: {}, list: [] });

const note = (kind) => (p, m, cfg) => {
  p.feed = [{ kind, key: m.key, args: m.args || {} }, ...p.feed].slice(0, cfg.sandbox.feedKeep);
};

// server message -> how it changes what the player knows
const ON = {
  clanMe:    (p, m) => { p.me = m; Object.assign(p.nicks, m.nicks); },
  clanLog:   (p, m) => { p.lines = m.lines; },
  clanList:  (p, m) => { p.list = m.clans; },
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

function clanScreen(p, id, cfg, myRole){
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
    applies: (c.applies || []).map((a) => ({ id: a.id, who: nickOf(p, cfg, a.id), color: sandboxOf(cfg, a.id).color })),
    pending: c.invites.map((i) => nickOf(p, cfg, i.id)),
    others: cfg.sandbox.players.filter((x) => !inClan.has(x.id)).map((x) => ({ value: x.id, label: x.nick })),
    frames: cfg.clan.frames.map((f) => ({ value: f, label: f, on: f === c.frame })),
  };
}

// a news / refusal line with player ids turned into nicks
const feedLine = (p, cfg) => (f) => ({
  ...f, args: f.args.who ? { ...f.args, who: nickOf(p, cfg, f.args.who) } : f.args,
});

export function screen(p, id, cfg, wallet){
  const c = p.me && p.me.clan;
  const myRole = c ? c.members.find((m) => m.id === id).role : "none";
  return {
    wallet,
    role: myRole,
    allowed: new Set(Object.keys(RIGHTS).filter((t) => may(myRole, t))),
    invites: p.me ? p.me.invites.map((i) => ({ id: i.clan, tag: i.tag, name: i.name, frame: i.frame })) : [],
    clan: c ? clanScreen(p, id, cfg, myRole) : null,
    list: c ? [] : p.list,
    lines: p.lines.map((l) => ({ at: l.at, nick: nickOf(p, cfg, l.id), color: sandboxOf(cfg, l.id).color, text: l.text })),
    feed: p.feed.map(feedLine(p, cfg)),
  };
}
