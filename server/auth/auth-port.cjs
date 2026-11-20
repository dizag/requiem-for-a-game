// auth-port.cjs — the auth port. An adapter turns a sign-in token into the
// relay's view of an account: { uid, verified } or null.
//
//   AuthPort.verify(token: string) -> Promise<{ uid: string, verified: boolean } | null>
//
// null for any bad, expired or revoked token; verify never throws and never
// rejects. Only uid and verified leave an adapter (privacy: email and name
// are dropped). Adapters: FakeAuth (a table), FirebaseAuth (firebase-admin's
// auth). Leaving Firebase = one new adapter with this verify.
/* containers-login Task 4. */
"use strict";

// the port's result, rebuilt from r with only its two fields; null when r is
// not a { uid: non-empty string, verified: boolean }
function checkAuthResult(r) {
  if (r === null || typeof r !== "object") return null;
  if (typeof r.uid !== "string" || r.uid === "" || typeof r.verified !== "boolean") return null;
  return { uid: r.uid, verified: r.verified };
}

module.exports = { checkAuthResult };
