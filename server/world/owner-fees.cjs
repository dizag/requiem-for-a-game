// owner-fees.cjs — OwnerFees: the owner's transit fee of a maze (economy
// plan, Task 12; pre-flight F12). {t:"fee", code, fee}: the owner of the
// maze at `code` (its record's CID) sets the fee a transit pays there. The
// fee is feeOf(Math.round(fee)), so in transit.feeMin..feeMax; it lands on
// the square (grid.setFee) and goes to the store (saveGrid). The answer is
// {t:"fee", code, fee}; a refusal is the same with the fee as it stands
// (null for no square) and refused: the key — refused.feeValue (not a
// finite number), refused.feeOwner (no maze of this CID at that code).
// {t:"fee", code} (no fee) is a read: {t:"fee", code, fee, read:true}.
// A transit that confirmed the old fee is then refused.fee (steps-entry).
/* Ids: the owner is ws.cid. A socket without one gets no answer. */
"use strict";

const sendTo = (ws, m) => ws.send(JSON.stringify(m));
const isFee = (v) => typeof v === "number" && Number.isFinite(v);
// owner 2026-12-08: {t:"fee", code} with no fee is a read (the page's slider)
const isRead = (m) => !Object.hasOwn(m, "fee");

class OwnerFees {
  constructor({ records, homes, feeOf, send = sendTo }) {
    this.records = records;         // MazeRecords (recAt: the maze's owner)
    this.homes = homes;             // HomeSquares (grid.byCode, grid.setFee, saveGrid)
    this.feeOf = feeOf;             // fee -> the fee clamped to transit.feeMin..feeMax
    this.send = send;               // (ws, msg) -> the reply
    // the refusals in their order: the first that holds is the answer
    this.REFUSALS = [
      ["refused.feeValue", (pid, sq, m) => !isRead(m) && !isFee(m.fee)],
      ["refused.feeOwner", (pid, sq) => !this.owns(pid, sq)],
    ];
  }

  owns(pid, sq) {
    const rec = sq ? this.records.recAt(sq) : null;
    return !!rec && rec.cid === pid;
  }

  // {t:"fee", code, fee}
  onFee(ws, m) {
    const pid = ws.cid;
    if (!pid || !m) return;
    const code = m.code, grid = this.homes.grid;
    const sq = (typeof code === "string" && grid) ? grid.byCode(code) : null;
    const no = this.REFUSALS.find(([, holds]) => holds(pid, sq, m));
    if (no) {
      this.send(ws, { t: "fee", code, fee: sq ? this.feeOf(sq.fee) : null, refused: no[0] });
      return;
    }
    if (isRead(m)) { this.send(ws, { t: "fee", code, fee: this.feeOf(sq.fee), read: true }); return; }
    const fee = this.feeOf(Math.round(m.fee));
    grid.setFee(code, fee);
    this.homes.saveGrid();
    this.send(ws, { t: "fee", code, fee });
  }
}

module.exports = { OwnerFees };
