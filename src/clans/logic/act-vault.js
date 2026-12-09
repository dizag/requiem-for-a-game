// act-vault.js — the clan's vault: deposit, withdraw, ask / approve / refuse,
// and the relay's fee cut. The rules hold no wallets: ctx.balance(id) reads
// one, and the moves go out in out.wallet for the host to make.
import { clanOf, book } from "./state.js";
import { badAmount } from "./checks.js";

const no = (key, args = {}) => ({ key, args });
const keep = (ctx) => ctx.cfg.clan.ledgerKeep;

function deposit(s, by, m, ctx, out){
  const bad = badAmount(m.n);
  if (bad) return no(bad);
  if (ctx.balance(by) < m.n) return no("clan.poor");
  const c = clanOf(s, by);
  c.vault.points += m.n;
  book(c, { delta: m.n, why: "deposit", by, at: ctx.now }, keep(ctx));
  out.wallet.push({ who: by, delta: -m.n, why: "clanDeposit" });
  out.news.push({ clan: c.id, key: "clan.deposited", args: { who: by, n: m.n } });
  return null;
}

// pay `n` from the vault to `to` (a withdraw or an approved ask)
function payOut(c, to, n, why, by, ctx, out){
  if (c.vault.points < n) return no("clan.vaultLow");
  c.vault.points -= n;
  book(c, { delta: -n, why, by, at: ctx.now }, keep(ctx));
  out.wallet.push({ who: to, delta: n, why: why === "ask" ? "clanAsk" : "clanWithdraw" });
  out.news.push({ clan: c.id, key: "clan.paid", args: { who: to, n } });
  return null;
}

function withdraw(s, by, m, ctx, out){
  return badAmount(m.n) ? no("clan.badAmount") : payOut(clanOf(s, by), by, m.n, "withdraw", by, ctx, out);
}

function ask(s, by, m, ctx, out){
  const bad = badAmount(m.n);
  if (bad) return no(bad);
  const c = clanOf(s, by);
  if (c.asks.filter((a) => a.by === by).length >= ctx.cfg.clan.asksMax) return no("clan.askOpen");
  const id = c.id + ":" + by + ":" + ctx.now;
  c.asks.push({ ask: id, by, n: m.n, at: ctx.now, until: ctx.now + ctx.cfg.clan.askTtlMs });
  out.news.push({ clan: c.id, key: "clan.asked", args: { who: by, n: m.n } });
  return null;
}

function findAsk(c, id){
  return c.asks.find((a) => a.ask === id);
}

function askOk(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const a = findAsk(c, m.ask);
  if (!a) return no("clan.noAsk");
  const bad = payOut(c, a.by, a.n, "ask", by, ctx, out);
  if (bad) return bad;
  c.asks = c.asks.filter((x) => x !== a);
  return null;
}

function askNo(s, by, m, ctx, out){
  const c = clanOf(s, by);
  const a = findAsk(c, m.ask);
  if (!a) return no("clan.noAsk");
  c.asks = c.asks.filter((x) => x !== a);
  out.news.push({ clan: c.id, key: "clan.askRefused", args: { who: a.by, n: a.n } });
  return null;
}

// the relay: member `who` earned a transit fee of `n`; the cut goes from
// their share into the vault (the traveller pays what they always paid)
function fee(s, by, m, ctx, out){
  const bad = badAmount(m.n);
  if (bad) return no(bad);
  const c = clanOf(s, m.who);
  const cut = c ? Math.floor(m.n * ctx.cfg.clan.feeCutPct / 100) : 0;
  if (!cut) return null;
  c.vault.points += cut;
  book(c, { delta: cut, why: "fee", by: m.who, at: ctx.now }, keep(ctx));
  out.wallet.push({ who: m.who, delta: -cut, why: "clanFee" });
  out.news.push({ clan: c.id, key: "clan.feeCut", args: { who: m.who, n: cut } });
  return null;
}

export const VAULT = {
  clanDeposit: deposit, clanWithdraw: withdraw, clanAsk: ask,
  clanAskOk: askOk, clanAskNo: askNo, clanFee: fee,
};
