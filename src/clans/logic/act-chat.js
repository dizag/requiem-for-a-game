// act-chat.js — the clan chat: one line from a member. Only the clan sees it
// (owner 2026-12-09: no chat for everyone).
import { clanOf } from "./state.js";

const no = (key, args = {}) => ({ key, args });

function say(s, by, m, { now, cfg }, out){
  const text = typeof m.text === "string" ? m.text.trim().slice(0, cfg.chat.lineMax) : "";
  if (!text) return no("chat.empty");
  const p = s.players[by];
  if (p.lastSay !== null && now - p.lastSay < cfg.chat.minGapMs) return no("chat.tooFast");
  const c = clanOf(s, by);
  const line = { clan: c.id, id: by, at: now, text };
  s.chat[c.id] = [...(s.chat[c.id] || []), line].slice(-cfg.chat.keep);
  p.lastSay = now;
  out.chat.push({ clan: c.id, line });
  return null;
}

export const CHAT = { clanSay: say };
