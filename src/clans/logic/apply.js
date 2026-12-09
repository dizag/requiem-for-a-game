// apply.js — the clans rules' one door: applyClan(state, by, msg, ctx).
// It never changes `state`: it works on a copy and returns
//   { ok: true, state, news, chat, touch, wallet }   or   { ok: false, key, args }.
// news  [{clan, key, args, to?}]  something happened (for the clan, or `to`)
// chat  [{clan, line}]            a new chat line
// touch [id]                      players whose own view changed
// wallet [{who, delta, why}]      wallet moves for the host to make
// kit   [{who, give|take}]        backpack moves for the host (act-store.js)
// ctx = { now, cfg (src/config/clans.json), newId(), balance(id),
//         delivered(id) (packages the player delivered in the game),
//         deliveredTo(id, owners) (those delivered to these owners' mazes),
//         pieceOf(id, type), fits(id, type), busy(id) (the backpack, act-store.js) }.
import { LIFE } from "./act-life.js";
import { MEMBERS } from "./act-members.js";
import { APPLY } from "./act-apply.js";
import { VAULT } from "./act-vault.js";
import { CHAT } from "./act-chat.js";
import { STORE } from "./act-store.js";
import { MOVE } from "./act-move.js";
import { roleOf, prune } from "./state.js";
import { may } from "./rights.js";

const ACTIONS = { ...LIFE, ...MEMBERS, ...APPLY, ...VAULT, ...CHAT, ...STORE, ...MOVE };

// why a sender who may not send `t` is refused: no clan when they need one,
// already in one when they must not be, else no right
const WHY_NOT = {
  none:  () => "clan.noClan",
  relay: () => "clan.noRight",
};
const whyNot = (role, t) => (may("none", t) && role !== "none" ? "clan.inClan" : (WHY_NOT[role] || (() => "clan.noRight"))());

export function applyClan(state, by, msg, ctx){
  const t = msg && msg.t;
  const act = ACTIONS[t];
  if (!act) return { ok: false, key: "clan.unknown", args: {} };
  if (by !== "relay" && !state.players[by]) return { ok: false, key: "clan.noHello", args: {} };
  const s = prune(structuredClone(state), ctx.now);
  const role = roleOf(s, by);
  if (!may(role, t)) return { ok: false, key: whyNot(role, t), args: {} };
  const out = { news: [], chat: [], touch: [], wallet: [], kit: [] };
  const bad = act(s, by, msg, ctx, out);
  return bad ? { ok: false, key: bad.key, args: bad.args || {} } : { ok: true, state: s, ...out };
}
