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
 * One listener per auth object (a WeakMap holder), however many calls.
 * @param {import("../../ports/auth.js").Auth} auth
 * @returns {Promise<string>}
 */
function freshToken(auth){
  let h = HOLDERS.get(auth);
  if (!h){ h = listen(auth); HOLDERS.set(auth, h); }
  return h.next();
}

// one token holder per auth object: a single onToken listener, however many
// calls ask. It keeps the latest token (the SDK pushes each refresh) and
// the callers waiting for the first one.
const HOLDERS = new WeakMap();
function listen(auth){
  let token = null;
  let failed = false;
  let waiting = [];
  auth.onToken((tok) => {
    token = tok || null;
    if (token) failed = false;
    if (token){ const w = waiting; waiting = []; w.forEach((p) => p.resolve(token)); }
  }, () => {
    token = null;
    failed = true;
    const w = waiting; waiting = [];
    w.forEach((p) => p.reject("popup"));
  });
  return { next: () => (token ? Promise.resolve(token) : failed ? Promise.reject("popup") : new Promise((resolve, reject) => waiting.push({ resolve, reject }))) };
}

export { pickAdminAuth, freshToken };
