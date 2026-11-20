// src/ports/auth.js — the Auth port (containers-login Task 11, goal 1, D3).
// JSDoc typedefs only: no code. Who the player is to the login provider;
// the page's account panel (src/app/account/) talks to it only through this
// shape. Adapters: src/adapters/auth-firebase/firebase-auth.js (Firebase
// Authentication: Google and email + password) and
// src/adapters/auth-none/none-auth.js (no login on this relay: /auth-config
// is 404). The provider's ID token goes to our relay ({t:"auth", token,
// tab}); a password goes only to the provider — never to our server, never
// logged, never in a URL, never stored by our code. A failed call rejects
// with an Error whose `code` is the provider's error code ("auth/…").

/**
 * @typedef {Object} AuthUser
 * @property {boolean} verified  the email is confirmed (Google: always)
 */

/**
 * @typedef {Object} Auth
 * @property {boolean} available  false: no login here (no button is shown)
 * @property {function(): Promise<void>} signInGoogle
 * @property {function(string, string): Promise<void>} signInEmail   (email, pass)
 * @property {function(string, string): Promise<void>} signUpEmail   (email, pass);
 *           the confirmation email goes out with it
 * @property {function(string): Promise<void>} resetPassword         (email)
 * @property {function(): Promise<void>} resendConfirm  the confirmation email again
 * @property {function(): Promise<void>} signOut
 * @property {function(function(?string): void, function(Error): void=): void} onToken
 *           (cb, failed) cb(token) on every sign-in and token refresh;
 *           cb(null) on sign-out; failed(err) when a signed-in user's token
 *           could not be had
 * @property {function(): ?AuthUser} user  the signed-in user, or null
 */

export {};
