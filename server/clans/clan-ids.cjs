// clan-ids.cjs — the clans never see a CID (design-clans.md, „Кланът в
// релето“). pseudoOf(cid) is the name a player has in the clans: "p" + the
// first 16 hex of sha256(cid). ClanIds keeps pseudonym -> CID so the relay
// can pay a player who is not online; only the relay reads it, it is never
// sent to a page.
"use strict";
const crypto = require("node:crypto");

const pseudoOf = (cid) => "p" + crypto.createHash("sha256").update(String(cid)).digest("hex").slice(0, 16);

class ClanIds {
  constructor(saved = {}) {
    this.byPseudo = new Map(Object.entries(saved || {}));   // a Map: "__proto__" is a plain key
  }
  note(cid) {
    const p = pseudoOf(cid);
    this.byPseudo.set(p, cid);
    return p;
  }
  cidOf(p) {
    return this.byPseudo.has(p) ? this.byPseudo.get(p) : null;
  }
  dump() {
    return Object.fromEntries(this.byPseudo);
  }
}

module.exports = { pseudoOf, ClanIds };
