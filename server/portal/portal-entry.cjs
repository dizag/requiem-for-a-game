// portal-entry.cjs — PortalEntry: the checks of a way into a maze — a
// join's via (world-map Task 7/8), the private room (foreign), and what is
// past a portal ({t:"beyond"}). Market T4: a market answers "market" and no
// join enters it; joins may leave from it (it is only a `from`).
"use strict";

const { TEMPO_PCT } = require("../../src/config/tempo.js");

// world-map Task 7: the entry modes a join may name (via.how)
const VIA_HOWS = new Set(["own", "enter", "transit", "attack"]);
// which squares each mode may enter (by whose, and the record)
const VIA_FITS = {
  own: (whose) => whose === "mine",
  enter: (whose, rec) => whose !== "market" && !rec,
  transit: (whose) => whose === "foreign",
  attack: (whose) => whose === "foreign",
};

class PortalEntry {
  constructor({ homes, records, knowledge, wallets, feeOf, world, notAttack, statsOf = () => ({}),
                tempoOf = () => TEMPO_PCT, mates = () => false }) {
    this.homes = homes;             // HomeSquares (homes.grid)
    this.records = records;         // MazeRecords (recAt)
    this.knowledge = knowledge;     // MapKnowledge (whoseOf, labelOf)
    this.wallets = wallets;         // relay-wallet.cjs createWallets (points)
    this.feeOf = feeOf;             // sq -> the transit fee of that square
    this.world = world;             // world.json (forms and their portals)
    this.notAttack = notAttack;     // the modes that are not an attack
    this.statsOf = statsOf;         // economy Task 13: owner -> {def, held} (owner-stats.cjs)
    this.tempoOf = tempoOf;         // maze tempo Task 7: sq -> its maze's tempo percent
    this.mates = mates;             // clans part 2: (cid, cid) -> clanmates of a full clan
  }

  // clans part 2: the maze on square sq is owned by a clanmate of cid
  mateOwns(sq, cid) {
    const rec = sq ? this.records.recAt(sq) : null;
    return !!rec && this.mates(rec.cid, cid);
  }

  // the transit fee cid pays on square sq: none to a clanmate
  transitFee(sq, cid) { return this.mateOwns(sq, cid) ? 0 : this.feeOf(sq); }

  // via {from, side, how, fee?} on a join to square sq -> {ok, why, portal}
  // (fee is taken and not used here: payment is Task 9)
  viaCheck(via, sq, cid) {
    if (!via || typeof via !== "object") return { ok: false, why: "via" };
    if (!sq) return { ok: false, why: "не е квадрат" };
    const how = via.how;
    if (!VIA_HOWS.has(how)) return { ok: false, why: "режим " + String(how) };
    const rec = this.records.recAt(sq);
    if (!VIA_FITS[how](this.knowledge.whoseOf(sq, cid), rec)) return { ok: false, why: "режимът не пасва" };
    const hasFrom = via.from !== undefined, hasSide = via.side !== undefined;
    if (hasFrom !== hasSide) return { ok: false, why: "from без side" };
    // fix round 1: a non-attack mode comes only through a portal — the
    // seat's mode on the relay is then always the mode the world gets in
    // portalIn (no self-granted transit for a cooled attacker)
    if (!hasSide) return this.notAttack.has(how) ? { ok: false, why: "без портал" } : { ok: true, portal: null };
    const nb = this.homes.grid.neighbour(sq.x, sq.y, String(via.side));
    if (!nb || nb.code !== via.from) return { ok: false, why: "не е съсед" };
    const form = this.world.forms.find((f) => f.map === sq.form);
    const p = form && form.portals && Object.hasOwn(form.portals, via.side) ? form.portals[via.side] : null;
    if (!p) return { ok: false, why: "няма портал" };
    return { ok: true, portal: { k: "portalIn", x: p[0], y: p[1], how: how } };
  }

  // Частна стая: всеки CID освен създателя е чужд (и празният CID).
  // Siege Task 18 (spec §7.2): a conquered maze of SIEGE_SEATS seats is
  // public — attackers come in; the 1-seat maze stays private.
  // World-map Task 7 (spec: the starter is no longer private): a room on
  // a square code (r.open) is open to everyone; the legacy code stays private.
  foreign(r, ws) {
    return r.kind === "conquest" && !r.sieged && !r.open &&
           (!ws.cid || ws.cid !== r.creator);
  }

  // the `to` of a beyond answer for neighbour square nb as cid sees it
  // (Market T4: no fee for a market; Market T6 uses it too)
  toOf(nb, cid) {
    const whose = this.knowledge.whoseOf(nb, cid);
    const to = { code: nb.code, map: nb.form, x: nb.x, y: nb.y, whose: whose, label: this.knowledge.labelOf(nb),
                 tempo: this.tempoOf(nb) };
    if (whose === "foreign") {
      to.fee = this.transitFee(nb, cid);
      if (this.mateOwns(nb, cid)) to.mate = true;   // clans part 2: no fee, no attack
      to.you = this.wallets.points(cid);   // world-map Task 9: the live balance
      Object.assign(to, this.statsOf(this.records.recAt(nb).cid));
    }
    return to;
  }

  /* {t:"beyond", side}: what is past the portal on `side` of the square
     this seated socket plays in — {t:"beyond", side, to: null} or to
     {code, map, x, y, whose, label, tempo} (tempo: that maze's speed
     percent; + fee and the CID's balance `you`
     for another's maze, R12; economy Task 13: + def and held, the owner's
     attacks defended and mazes held). Nothing is learned (known) by asking. */
  onBeyond(ws, m) {
    const side = String(m.side);
    const r = ws.room;
    const grid = this.homes.grid;
    const here = (r && ws.idx >= 0 && r.sq && grid) ? grid.at(r.sq.x, r.sq.y) : null;
    const nb = (here && here.gen === r.sq.gen) ? grid.neighbour(here.x, here.y, side) : null;
    if (!nb) { ws.send(JSON.stringify({ t: "beyond", side: side, to: null })); return; }
    const to = this.toOf(nb, ws.cid);
    if (ws.readyState === 1) ws.send(JSON.stringify({ t: "beyond", side: side, to: to }));
  }
}

module.exports = { PortalEntry, VIA_HOWS, VIA_FITS };
