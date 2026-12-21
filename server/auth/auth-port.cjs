// auth-port.cjs — the auth port. An adapter turns a sign-in token into the
// relay's view of an account: (uid, verified, e-mail, first name) or null.
//
//   AuthPort.verify(token) -> Promise<{ uid, verified, email, emailVerified, firstName } | null>
//
// null for any bad, expired or revoked token; verify never throws and never
// rejects. e-mail/name are passed through for the admin check and the
// nickname seed only; never logged, never sent to a client. Adapters:
// FakeAuth (a table), FirebaseAuth (firebase-admin's auth). Leaving Firebase = one new adapter with this verify.
/* containers-login Task 4. */
"use strict";

const N = require("../../src/config/relay-numbers.cjs");

// a trimmed, lower-cased e-mail; "" for anything but a string
const emailOf = (v) => (typeof v === "string" ? v.trim().toLowerCase() : "");

// the first whitespace-separated word of a name, cut to NICK_MAX; "" for anything but a string
const firstNameOf = (v) =>
  (typeof v === "string" ? (v.trim().split(/\s+/)[0] || "").slice(0, N.NICK_MAX) : "");

// the port's result, rebuilt from r; null when r is not a
// { uid: non-empty string, verified: boolean }
function checkAuthResult(r) {
  if (r === null || typeof r !== "object") return null;
  if (typeof r.uid !== "string" || r.uid === "" || typeof r.verified !== "boolean") return null;
  return { uid: r.uid, verified: r.verified, email: emailOf(r.email),
           emailVerified: r.emailVerified === true, firstName: firstNameOf(r.name) };
}

module.exports = { checkAuthResult, emailOf, firstNameOf };
