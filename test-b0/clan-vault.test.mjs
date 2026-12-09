// clan-vault.test.mjs — clans sandbox: the clan's vault. Deposits come out of
// the member's wallet, the leader and officers withdraw, a member asks and an
// officer approves, and a cut of every transit fee a member earns goes in.
// The rules do not hold wallets: they return wallet moves for the host.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applyClan } from "../src/clans/logic/apply.js";
import { emptyClans, hello } from "../src/clans/logic/state.js";
import CFG from "../src/config/clans.json" with { type: "json" };

const ctx = (now = 1000, wallet = 500) => ({ now, cfg: CFG, newId: () => "c-1", balance: () => wallet });
const run = (s, by, msg, now, wallet) => {
  const r = applyClan(s, by, msg, ctx(now, wallet));
  assert.ok(r.ok, "refused: " + r.key);
  return r;
};
const no = (s, by, msg, now, wallet) => applyClan(s, by, msg, ctx(now, wallet)).key;
const vault = (s) => s.clans["c-1"].vault;

function band(){
  let s = ["ana", "bob", "cez"].reduce((a, id) => hello(a, id, id), emptyClans());
  s = run(s, "ana", { t: "clanCreate", name: "Requiem", tag: "RQM" }).state;
  for (const id of ["bob", "cez"]){
    s = run(s, "ana", { t: "clanInvite", who: id }).state;
    s = run(s, id, { t: "clanAccept", clan: "c-1" }).state;
  }
  return run(s, "ana", { t: "clanRole", who: "bob", role: "officer" }).state;
}

test("deposit: the points leave the wallet and enter the vault", () => {
  const r = run(band(), "cez", { t: "clanDeposit", n: 120 });
  assert.equal(vault(r.state).points, 120);
  assert.deepEqual(r.wallet, [{ who: "cez", delta: -120, why: "clanDeposit" }]);
  assert.equal(vault(r.state).ledger[0].why, "deposit");
});

test("deposit: not more than the wallet holds, and a whole positive number", () => {
  assert.equal(no(band(), "cez", { t: "clanDeposit", n: 600 }, 1000, 500), "clan.poor");
  assert.equal(no(band(), "cez", { t: "clanDeposit", n: 0 }), "clan.badAmount");
  assert.equal(no(band(), "cez", { t: "clanDeposit", n: 1.5 }), "clan.badAmount");
});

test("withdraw: leader and officer yes, member no, never below 0", () => {
  let s = run(band(), "cez", { t: "clanDeposit", n: 100 }).state;
  assert.equal(no(s, "cez", { t: "clanWithdraw", n: 10 }), "clan.noRight");
  assert.equal(no(s, "bob", { t: "clanWithdraw", n: 101 }), "clan.vaultLow");
  const r = run(s, "bob", { t: "clanWithdraw", n: 40 });
  assert.equal(vault(r.state).points, 60);
  assert.deepEqual(r.wallet, [{ who: "bob", delta: 40, why: "clanWithdraw" }]);
});

test("ask: a member asks, an officer approves, the member is paid", () => {
  let s = run(band(), "ana", { t: "clanDeposit", n: 100 }).state;
  s = run(s, "cez", { t: "clanAsk", n: 30 }).state;
  const ask = s.clans["c-1"].asks[0];
  assert.equal(ask.by, "cez");
  assert.equal(no(s, "cez", { t: "clanAsk", n: 5 }), "clan.askOpen");
  assert.equal(no(s, "cez", { t: "clanAskOk", ask: ask.ask }), "clan.noRight");
  const r = run(s, "bob", { t: "clanAskOk", ask: ask.ask });
  assert.equal(vault(r.state).points, 70);
  assert.deepEqual(r.wallet, [{ who: "cez", delta: 30, why: "clanAsk" }]);
  assert.equal(r.state.clans["c-1"].asks.length, 0);
});

test("ask: refused, or expired, it goes without paying", () => {
  let s = run(band(), "ana", { t: "clanDeposit", n: 100 }).state;
  s = run(s, "cez", { t: "clanAsk", n: 30 }, 1000).state;
  const id = s.clans["c-1"].asks[0].ask;
  const r = run(s, "ana", { t: "clanAskNo", ask: id });
  assert.equal(r.state.clans["c-1"].asks.length, 0);
  assert.deepEqual(r.wallet, []);
  const late = 1000 + CFG.clan.askTtlMs + 1;
  assert.equal(no(s, "ana", { t: "clanAskOk", ask: id }, late), "clan.noAsk");
});

test("fee: only the relay sends it; the cut goes to the vault, the rest to the owner", () => {
  const s = band();
  assert.equal(no(s, "cez", { t: "clanFee", who: "cez", n: 100 }), "clan.noRight");
  const r = run(s, "relay", { t: "clanFee", who: "cez", n: 100 });
  const cut = Math.floor(100 * CFG.clan.feeCutPct / 100);
  assert.equal(vault(r.state).points, cut);
  assert.equal(vault(r.state).ledger[0].why, "fee");
  assert.deepEqual(r.wallet, [{ who: "cez", delta: -cut, why: "clanFee" }]);
});

test("fee: a player without a clan keeps the whole fee", () => {
  const s = hello(band(), "dim", "dim");
  const r = run(s, "relay", { t: "clanFee", who: "dim", n: 100 });
  assert.deepEqual(r.wallet, []);
});

test("the ledger keeps the last ledgerKeep moves", () => {
  let s = band();
  for (let i = 0; i < CFG.clan.ledgerKeep + 5; i++) s = run(s, "ana", { t: "clanDeposit", n: 1 }).state;
  assert.equal(vault(s).ledger.length, CFG.clan.ledgerKeep);
});
