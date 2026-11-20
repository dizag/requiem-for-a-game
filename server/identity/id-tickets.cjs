// id-tickets.cjs — IdTickets: the relay's proof of an id. A ticket is
// key = exp + "." + base64url(HMAC-SHA256(secret, id + "|" + exp)).
/* containers-login Task 2. A guest's ticket has exp 0 (never expires) and
   its id is "g-" + base64url(idBytes random); an account's id is its uid
   and its ticket lasts accountTtlMs. check compares the MACs with
   timingSafeEqual. The secret comes in through the constructor and is
   never logged. */
"use strict";
const crypto = require("crypto");
const { GUEST } = require("./guest-id.cjs");

const EXP_RE = /^(0|[1-9][0-9]{0,15})\.([A-Za-z0-9_-]+)$/;

class IdTickets {
  constructor({ key, clock, accountTtlMs, idBytes }) {
    this.key = key;                   // the HMAC secret (string or Buffer)
    this.clock = clock;               // { now }
    this.accountTtlMs = accountTtlMs; // an account ticket's life (ms)
    this.idBytes = idBytes;           // random bytes of a guest id
  }

  mac(id, exp) {
    return crypto.createHmac("sha256", this.key).update(id + "|" + exp).digest("base64url");
  }
  ticket(id, exp) { return exp + "." + this.mac(id, exp); }

  issueGuest() {
    const id = GUEST + crypto.randomBytes(this.idBytes).toString("base64url");
    return { id, key: this.ticket(id, 0) };
  }
  forAccount(uid) {
    const exp = this.clock.now() + this.accountTtlMs;
    return { id: uid, key: this.ticket(uid, exp), exp };
  }

  // the exp of a well-signed ticket of this id (a guest's 0 only for a
  // "g-" id, an account's > 0 only for another id), else null
  signedExp(id, key) {
    if (typeof id !== "string" || !id || typeof key !== "string") return null;
    const m = EXP_RE.exec(key);
    if (!m) return null;
    const exp = Number(m[1]);
    if ((exp === 0) !== id.startsWith(GUEST)) return null;
    const want = Buffer.from(this.mac(id, exp));
    const got = Buffer.from(m[2]);
    if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
    return exp;
  }
  check(id, key) {
    const exp = this.signedExp(id, key);
    if (exp === null) return null;
    if (exp === 0) return "guest";
    return this.clock.now() <= exp ? "account" : null;
  }
  // a well-signed account ticket past its exp
  expired(id, key) {
    const exp = this.signedExp(id, key);
    return exp !== null && exp > 0 && this.clock.now() > exp;
  }
}

module.exports = { IdTickets };
