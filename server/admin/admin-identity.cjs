// admin-identity.cjs — AdminIdentity: the one answer to "is this verified
// login the owner?". players-admin Task 2: the relay's admin is the owner's
// Google account — the auth port's result (AuthPort.verify) with a verified
// e-mail equal to the owner's (PAC_ADMIN_EMAIL). An empty owner e-mail turns
// the admin login off (`on` false). Both e-mails are trimmed and lower-cased
// (the auth port does it for its side). The e-mail is never logged.
"use strict";

const norm = (email) => String(email || "").trim().toLowerCase();

class AdminIdentity {
  constructor({ email }) {
    this.email = norm(email);       // the owner's e-mail ("" = no admin)
    this.on = this.email !== "";
  }

  // r: the auth port's result (or null) -> true only for the owner, verified
  isAdmin(r) {
    return this.on && !!r && r.emailVerified === true && norm(r.email) === this.email;
  }
}

module.exports = { AdminIdentity };
