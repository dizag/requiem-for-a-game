// firebase-auth.cjs — FirebaseAuth: the auth port over firebase-admin's auth
// (injected; this file never requires firebase-admin). verifyIdToken(token,
// true) also checks revocation; any throw (bad, expired, revoked) -> null.
// verified: a confirmed e-mail, or a Google sign-in (Google vouches for it).
// e-mail, verified e-mail and name go through the port (never logged, never sent to a client).
/* containers-login Task 4. */
"use strict";
const { checkAuthResult } = require("./auth-port.cjs");

const GOOGLE = "google.com";

class FirebaseAuth {
  constructor({ auth }) {
    this.auth = auth;  // firebase-admin Auth: verifyIdToken(token, checkRevoked)
  }

  async verify(token) {
    if (typeof token !== "string" || token === "") return null;
    let decoded;
    try { decoded = await this.auth.verifyIdToken(token, true); } catch { return null; }
    if (decoded === null || typeof decoded !== "object") return null;
    return checkAuthResult({ uid: decoded.uid, verified: isVerified(decoded), email: decoded.email,
                            emailVerified: decoded.email_verified === true, name: decoded.name });
  }
}

function isVerified(decoded) {
  const provider = decoded.firebase && decoded.firebase.sign_in_provider;
  return decoded.email_verified === true || provider === GOOGLE;
}

module.exports = { FirebaseAuth };
