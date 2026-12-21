// src/app/admin/admin-auth.js — players-admin Task 3: the admin page's Google
// sign-in, behind two small functions. It mirrors src/app/main.js pickAuth
// and reuses the Firebase adapter (src/adapters/auth-firebase); the token
// lives only in memory, in the caller's hands for one frame.
import { createFirebaseAuth } from "../../adapters/auth-firebase/firebase-auth.js";

/**
 * GET /auth-config is the public Firebase web config; anything but a 200
 * with a config means the admin login is off here (null).
 * @param {{fetchFn?:Function, createAuth?:Function}} [o]
 * @returns {Promise<import("../../ports/auth.js").Auth|null>}
 */
async function pickAdminAuth({ fetchFn = globalThis.fetch.bind(globalThis), createAuth = (cfg) => createFirebaseAuth(cfg, { win: window }) } = {}){
  try {
    const r = await fetchFn("/auth-config", { cache: "no-store" });
    if (r.ok) return createAuth(await r.json());
  } catch (e){}
  return null;
}

/**
 * The next signed-in ID token (a fresh one when the SDK's has expired).
 * Rejects with "popup" when the SDK could not give one.
 * @param {import("../../ports/auth.js").Auth} auth
 * @returns {Promise<string>}
 */
function freshToken(auth){
  return new Promise((resolve, reject) => {
    auth.onToken((token) => { if (token) resolve(token); }, () => reject("popup"));
  });
}

export { pickAdminAuth, freshToken };
