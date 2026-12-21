// admin-identity.cjs — AdminIdentity: the one answer to "is this verified
// login an owner?". players-admin Task 2: the relay's admin is the owner's
// Google account — the auth port's result (AuthPort.verify) with a verified
// e-mail equal to an owner's. owner 2026-12-21: PAC_ADMIN_EMAIL is a
// comma-separated list (the owner has two accounts); each entry is trimmed
// and lower-cased, empty ones are dropped, and any entry matches. One e-mail
// works as before. An empty list turns the admin login off (`on` false).
// The auth port trims and lower-cases its side too. An e-mail is never logged.
"use strict";

const norm = (email) => String(email || "").trim().toLowerCase();
const SEP = ",";

// "a@x, B@y ,," -> Set {"a@x", "b@y"}
const listOf = (emails) => new Set(String(emails || "").split(SEP).map(norm).filter((e) => e !== ""));

class AdminIdentity {
  constructor({ email }) {
    this.emails = listOf(email);    // the owners' e-mails (empty = no admin)
    this.on = this.emails.size > 0;
  }

  // r: the auth port's result (or null) -> true only for an owner, verified
  isAdmin(r) {
    return this.on && !!r && r.emailVerified === true && this.emails.has(norm(r.email));
  }
}

module.exports = { AdminIdentity };
