// owner-alerts.cjs — OwnerAlerts: tells a maze's owner that a siege ended.
/* Remote command Task 1: when the last attacker leaves an owned maze
   (Conquest emits "defended" {cid, code}) the owner hears {t:"alert", code,
   n:0} on all its sockets (the page clears its bar) and gets a fresh map
   (each of its squares carries `attackers`, so a reloaded page shows the
   right frame too). Subscribes in its constructor, before any emit. */
"use strict";

class OwnerAlerts {
  constructor({ events, toCid, pushMap }) {
    this.toCid = toCid;       // (cid, msg) -> every socket of the CID
    this.pushMap = pushMap;   // cid -> push its map (MapKnowledge)
    events.on("defended", (e) => this.ended(e));
  }
  ended({ cid, code }) {
    this.toCid(cid, { t: "alert", code: code, n: 0 });
    this.pushMap(cid);
  }
}

module.exports = { OwnerAlerts };
