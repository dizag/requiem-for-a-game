// relay-wallet.cjs — world-map Task 9 (rulings R12): the points wallets as
// the relay uses them, and the transit fee.
//
// The store (relay-store.cjs) is the only way to a balance, and its methods
// are async. The game path never waits for it: this module keeps every
// balance in memory (loaded at startup from loadAll().wallets) and moves it
// synchronously, so a payment and its seat run in one turn of the relay's
// message handler and two joins can never spend the same points. Each move
// goes on to the store's addPoints without waiting (its ledger and file).
"use strict";
const { DEFAULTS } = require("./src/config/numbers.js");
const { bankedOf } = require("./src/config/wallet-rate.js");

// a finite number as an integer, else null
const num = (v) => (typeof v === "number" && Number.isFinite(v)) ? Math.round(v) : null;

// feeOf(slot, n) = clamp(slot ?? n.TRANSIT_FEE, n.TRANSIT_FEE_MIN, n.TRANSIT_FEE_MAX),
// and sane for any numbers: a min above the max is read as the same two
// bounds (never a throw); a slot or a default that is not a finite number
// falls back (slot -> the default -> the config default). Always an integer.
function feeOf(slot, n = DEFAULTS) {
  const a = num(n.TRANSIT_FEE_MIN) ?? DEFAULTS.TRANSIT_FEE_MIN;
  const b = num(n.TRANSIT_FEE_MAX) ?? DEFAULTS.TRANSIT_FEE_MAX;
  const want = num(slot) ?? num(n.TRANSIT_FEE) ?? DEFAULTS.TRANSIT_FEE;
  return Math.min(Math.max(a, b), Math.max(Math.min(a, b), want));
}

/* final review: earnOf(score, map, n) -> the points one stay may add:
   an integer score >= 0 (a page reports its own), at the map's rate (owner
   2026-12-20, src/config/wallet-rate.js), cut to n.WALLET_EARN_MAX;
   null for anything else (no gain). */
function earnOf(score, map, n = DEFAULTS) {
  if (!Number.isSafeInteger(score) || score < 0) return null;
  const max = num(n.WALLET_EARN_MAX) ?? DEFAULTS.WALLET_EARN_MAX;
  return Math.min(bankedOf(score, map, n), max);
}

// store = the storage controller; onErr(pid) -> the catch for its addPoints;
// onMove(pid), optional: a balance moved (owner 2026-12-19: its player is told)
function createWallets(store, onErr, onMove = () => {}) {
  const pts = new Map();          // pid -> points (a Map: any pid is a plain key)
  const points = (pid) => pts.get(pid) || 0;
  // true when the balance moved; never below 0 (as the store's own rule)
  function add(pid, delta, why, ref) {
    if (typeof pid !== "string" || pid === "" || !Number.isSafeInteger(delta)) return false;
    const have = points(pid);
    if (have + delta < 0 || !Number.isSafeInteger(have + delta)) return false;
    pts.set(pid, have + delta);
    store.addPoints(pid, delta, why, ref).catch(onErr(pid));
    onMove(pid);
    return true;
  }
  return {
    // {pid: points} as the store loaded it
    load(all) { for (const pid of Object.keys(all || {})) pts.set(pid, all[pid]); },
    points,
    add,
    /* containers-login Task 7: all of `from`'s points go to `to` in memory
       only -> the delta; the caller's commit writes the one ledger entry */
    moveAll(from, to) {
      const delta = points(from);
      pts.delete(from);
      if (delta) pts.set(to, points(to) + delta);
      return delta;
    },
    // R12: the payer's fee goes to the owner -> null, or the refusal key
    pay(payer, owner, fee, ref) {
      if (points(payer) < fee) return "refused.funds";
      add(payer, -fee, "fee", ref);
      add(owner, fee, "feeIn", ref);
      return null;
    },
    // R12: the seat failed after the payment — the fee goes back
    refund(payer, owner, fee, ref) {
      add(owner, -fee, "refund", ref);
      add(payer, fee, "refund", ref);
    },
  };
}

module.exports = { feeOf, earnOf, createWallets };
