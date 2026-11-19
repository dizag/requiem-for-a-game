// util.cjs — the relay's small stateless helpers that several parts take:
// the CID's log tag (cidTag), the store's and the wallet's failure lines
// (storeErr, walletErr) and the transit fee of a square (feeFor).
/* SOLID split Task 14: these were helpers of net-server.js (module level
   or closures of startServer). They hold no state. */
"use strict";
const crypto = require("crypto");
const Wallet = require("../relay-wallet.cjs");

// Необратим кратък етикет на CID за огледа (/debug): различава собствениците,
// без да издава самия CID, който е удостоверението за частната стая.
function cidTag(cid) {
  return crypto.createHash("sha256").update(String(cid)).digest("hex").slice(0, 8);
}

/* World-map Task 6: every store change goes out without waiting (the game
   never waits for the disk); a failed one is a console line. */
const storeErr = (what) => (e) =>
  console.log("[свят] запис в хранилището (" + what + ") не мина — " + e.message);
// World-map Task 9: a wallet move the store did not take
const walletErr = (pid) => (e) =>
  console.log("[свят] портфейл " + cidTag(pid) + ": записът не мина — " + e.message);

/* World-map Task 8 (R12): the fee a transit pays to cross a maze —
   clamp(sq.fee ?? TRANSIT_FEE, TRANSIT_FEE_MIN, TRANSIT_FEE_MAX) of the
   numbers `nums`; the clamp lives in relay-wallet.cjs (Task 9). */
const feeFor = (nums) => (sq) => Wallet.feeOf(sq ? sq.fee : null, nums);

module.exports = { cidTag, storeErr, walletErr, feeFor };
