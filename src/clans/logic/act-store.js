// act-store.js — the clan's store of artifacts (design-clans.md, owner
// decision 7): put one piece in, take one out (leader, officer), ask for one
// (member) and approve / refuse the ask (leader, officer) — the vault's rule.
// The rules hold no backpacks: ctx.pieceOf(id, type) reads the piece a
// backpack would give, ctx.fits(id, type) says one more fits, ctx.busy(id)
// says the player sits in a maze; the moves go out in out.kit for the host:
// {who, give: type} (one piece out of the backpack), {who, take: piece}.
import { clanOf, memberOf } from "./state.js";

const no = (key, args = {}) => ({ key, args });
const pieceOf = (it) => ({ type: it.type, left: it.left, hp: it.hp });
const findItem = (c, id) => c.store.find((it) => it.item === id);

function put(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const piece = typeof m.type === "string" ? ctx.pieceOf(by, m.type) : null;
  if (!piece) return no("clan.storeNone");
  if (ctx.busy(by)) return no("clan.storeBusy");
  if (c.store.length >= ctx.cfg.clan.storeMax) return no("clan.storeFull");
  c.storeNext = (c.storeNext || 0) + 1;
  c.store.push({ item: "i" + c.storeNext, ...pieceOf(piece), by, at: ctx.now });
  out.kit.push({ who: by, give: piece.type });
  out.news.push({ clan: c.id, key: "clan.stored", args: { who: by, type: piece.type } });
  return null;
}

// hand item `it` to `to` (a take or an approved ask), or why not
function handOut(c, it, to, ctx, out){
  if (ctx.busy(to)) return no("clan.storeBusy");
  if (!ctx.fits(to, it.type)) return no("clan.storeNoRoom");
  c.store = c.store.filter((x) => x !== it);
  c.itemAsks = c.itemAsks.filter((a) => a.item !== it.item);
  out.kit.push({ who: to, take: pieceOf(it) });
  out.touch.push(to);
  out.news.push({ clan: c.id, key: "clan.tookItem", args: { who: to, type: it.type } });
  return null;
}

function take(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const it = findItem(c, m.item);
  return it ? handOut(c, it, by, ctx, out) : no("clan.noItem");
}

function ask(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const it = findItem(c, m.item);
  if (!it) return no("clan.noItem");
  if (c.itemAsks.filter((a) => a.by === by).length >= ctx.cfg.clan.asksMax) return no("clan.askOpen");
  const id = c.id + ":" + by + ":" + it.item + ":" + ctx.now;
  c.itemAsks.push({ ask: id, by, item: it.item, type: it.type, at: ctx.now, until: ctx.now + ctx.cfg.clan.askTtlMs });
  out.news.push({ clan: c.id, key: "clan.askedItem", args: { who: by, type: it.type } });
  return null;
}

const findAsk = (c, id) => c.itemAsks.find((a) => a.ask === id && memberOf(c, a.by));

function askOk(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const a = findAsk(c, m.ask);
  if (!a) return no("clan.noAsk");
  const it = findItem(c, a.item);
  return it ? handOut(c, it, a.by, ctx, out) : no("clan.noItem");
}

function askNo(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const a = findAsk(c, m.ask);
  if (!a) return no("clan.noAsk");
  c.itemAsks = c.itemAsks.filter((x) => x !== a);
  out.touch.push(a.by);
  out.news.push({ clan: c.id, key: "clan.itemRefused", args: { who: a.by, type: a.type } });
  return null;
}

export const STORE = {
  clanStorePut: put, clanStoreTake: take, clanStoreAsk: ask,
  clanStoreOk: askOk, clanStoreNo: askNo,
};
