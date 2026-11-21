// src/adapters/auth-firebase/firebase-auth.js — the Auth port
// (src/ports/auth.js) over Firebase Authentication: Google (popup) and
// email + password. The modular JS SDK loads from gstatic at FIREBASE_SDK,
// an exact version frozen here — a dependency pin like package.json, not a
// game number (src/config/numbers.js feeds the rules hash). It loads in the
// background: the page never waits for it, a call waits for it, and a
// failed load rejects every call (code "auth/sdk"). Token refresh is the
// SDK's own onIdTokenChanged (no refresh number). Only Auth: the browser
// never talks to the database (C2). The password goes to Firebase only —
// never logged, never in a URL, never kept here.
//   config: the public web config from GET /auth-config. Its `emulator`
//           (dev only, Task 14: the auth emulator's URL) is not app config:
//           the SDK is pointed at that emulator instead of real Firebase.
//           A `{host}` in it is the host the page was opened from (so a
//           phone on the home network reaches the emulator on this
//           machine), 127.0.0.1 without a window.
//   win:    window (optional) — an unconfirmed user who comes back to the
//           tab is checked again, so a confirmed email logs in without a reload.

export const FIREBASE_SDK = "13.2.0";
const SDK_APP = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}/firebase-app.js`;
const SDK_AUTH = `https://www.gstatic.com/firebasejs/${FIREBASE_SDK}/firebase-auth.js`;

// the emulator's URL with {host} filled in from the page's own address
function emulatorUrl(emulator, win){
  const host = (win && win.location && win.location.hostname) || "127.0.0.1";
  return String(emulator).replace("{host}", host);
}

function sdkError(){ const e = new Error("the login library did not load"); e.code = "auth/sdk"; return e; }

class FirebaseAuth {
  available = true;
  #ready;          // Promise<{fb, auth}>
  #user = null;    // the SDK's current user (verified is read from it)

  constructor(config, { win = null, load = (u) => import(u) } = {}){
    const { emulator, ...appConfig } = config;
    this.#ready = Promise.all([load(SDK_APP), load(SDK_AUTH)])
      .then(([app, fb]) => {
        const auth = fb.getAuth(app.initializeApp(appConfig));
        if (emulator) fb.connectAuthEmulator(auth, emulatorUrl(emulator, win), { disableWarnings: true });
        return { fb, auth };
      });
    this.#ready.catch(() => {});
    if (win) win.addEventListener("focus", () => { this.#recheck(); });
  }

  signInGoogle(){ return this.#call(({ fb, auth }) => fb.signInWithPopup(auth, new fb.GoogleAuthProvider())); }
  signInEmail(email, pass){
    return this.#call(({ fb, auth }) => fb.signInWithEmailAndPassword(auth, String(email), String(pass)));
  }
  signUpEmail(email, pass){
    return this.#call(async ({ fb, auth }) => {
      const cred = await fb.createUserWithEmailAndPassword(auth, String(email), String(pass));
      await fb.sendEmailVerification(cred.user);
    });
  }
  resetPassword(email){ return this.#call(({ fb, auth }) => fb.sendPasswordResetEmail(auth, String(email))); }
  resendConfirm(){
    return this.#call(({ fb, auth }) => (auth.currentUser ? fb.sendEmailVerification(auth.currentUser) : null));
  }
  signOut(){ return this.#call(({ fb, auth }) => fb.signOut(auth)); }

  // a token the SDK could not give is reported (failed), never swallowed
  onToken(cb, failed = () => {}){
    this.#ready.then(({ fb, auth }) => fb.onIdTokenChanged(auth, async (u) => {
      this.#user = u || null;
      let token = null;
      if (u) try { token = await u.getIdToken(); } catch (e){ failed(e); return; }
      cb(token);
      // a page opened after the e-mail was confirmed elsewhere: the SDK's
      // saved user still says unconfirmed until it is reloaded
      if (u && !u.emailVerified) this.#recheck();
    }), () => {});
  }

  user(){ return this.#user ? { verified: !!this.#user.emailVerified } : null; }

  async #call(fn){
    let sdk;
    try { sdk = await this.#ready; } catch (e){ throw sdkError(); }
    await fn(sdk);
  }
  // an unconfirmed user came back: reload; once confirmed, a fresh token
  // (onIdTokenChanged sends it to the relay again)
  async #recheck(){
    const u = this.#user;
    if (!u || u.emailVerified) return;
    try {
      await u.reload();
      if (u.emailVerified) await u.getIdToken(true);
    } catch (e){}
  }
}

/** @returns {import("../../ports/auth.js").Auth} */
export function createFirebaseAuth(config, opts){ return new FirebaseAuth(config, opts); }
