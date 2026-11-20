// src/app/account/model.js — the account panel's state and what it shows,
// as plain data (containers-login Task 11: model / commands / view / wire).
// No DOM, no timers, no password: the form's fields go straight from the
// view to the auth port.
//   state   guest | signingIn | unverified | account | evicted
//   notice  a lang key shown in the panel, or null
//   form    the login form is open (a guest asked for it)
//   stats   the record's stats ({t:"profile"} reply), or null
// viewOf(S) -> {tpl, text?, notice, buttons, stats?} — which index.html template
// the view clones and the [data-x] buttons it shows — or null: nothing at
// all (a guest where there is no login). A guest sees one small button;
// nothing here ever blocks play.

/** Firebase error code -> lang key (null: no notice, e.g. a closed popup). */
export const FIREBASE_ERR = Object.freeze({
  "auth/wrong-password": "account.err.wrong",
  "auth/user-not-found": "account.err.wrong",
  "auth/email-already-in-use": "account.err.taken",
  "auth/weak-password": "account.err.weak",
  "auth/too-many-requests": "account.err.busy",
  "auth/popup-closed-by-user": null,
  // the SDK's code for a wrong email or password since email enumeration
  // protection (it no longer tells wrong-password from user-not-found)
  "auth/invalid-credential": "account.err.wrong",
});

/** A Firebase error code -> its lang key; any other code -> account.err.other. */
export function errKey(code){
  return typeof code === "string" && Object.hasOwn(FIREBASE_ERR, code) ? FIREBASE_ERR[code] : "account.err.other";
}

/** The record's stats, in the order the panel lists them (store-data STATS). */
export const STATS = Object.freeze(["games", "wins", "deaths", "conquests", "defended",
                                    "transitsPaid", "transitsEarned"]);
const STAT_KEY = Object.freeze(Object.fromEntries(STATS.map((s) => [s, "account.stat." + s])));

export class AccountModel {
  #S; #subs = [];

  constructor({ canLogin = false, state = "guest" } = {}){
    this.#S = Object.freeze({ canLogin: !!canLogin, state, notice: null, form: false, stats: null });
  }

  get(){ return this.#S; }

  set(patch){
    this.#S = Object.freeze({ ...this.#S, ...patch });
    for (const f of this.#subs) try { f(this.#S); } catch (e){}
  }

  subscribe(f){ this.#subs.push(f); }
}

// the notice under a notice template's own line (not that line again)
const other = (S, text) => (S.notice === text ? null : S.notice);

// a state -> what the panel shows
const VIEW = {
  guest: (S) => {
    if (!S.canLogin) return null;
    return S.form ? { tpl: "accountFormTpl", notice: S.notice, buttons: ["google", "login", "signup", "reset", "cancel"] }
                  : { tpl: "accountPanelTpl", notice: S.notice, buttons: ["open"] };
  },
  signingIn: () => ({ tpl: "accountPanelTpl", notice: "account.signingIn", buttons: [] }),
  unverified: (S) => ({ tpl: "accountNoticeTpl", text: "account.confirmEmail", notice: other(S, "account.confirmEmail"),
                        buttons: ["resend", "logout"] }),
  account: (S) => ({ tpl: "accountProfileTpl", notice: S.notice, buttons: ["profile", "logout"],
                     stats: S.stats ? STATS.map((s) => ({ key: STAT_KEY[s], n: S.stats[s] | 0 })) : null }),
  evicted: (S) => ({ tpl: "accountNoticeTpl", text: "account.elsewhere", notice: other(S, "account.elsewhere"),
                     buttons: ["playHere"] }),
};

/** What the view draws for the state S (null: nothing). */
export function viewOf(S){
  return Object.hasOwn(VIEW, S.state) ? VIEW[S.state](S) : null;
}
