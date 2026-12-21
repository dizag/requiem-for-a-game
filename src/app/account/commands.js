// src/app/account/commands.js — AccountCommands: the account panel's
// controller (containers-login Task 11, goal 1, D3, C1, C3). Three tables:
//   run(name, args)  the panel's commands (the view's [data-x] buttons):
//                    open / cancel the form, login (Google or email),
//                    signup, reset, resend, logout, profile, playHere;
//   onReply(m)       the relay's {t:"auth", k} and {t:"profile", p};
//   onEvent(name)    the id client's "evicted" and "id".
// A login that cannot finish — the line lost its message (onDrop) or the
// provider gave no token (the port's onToken failed) — goes back to the
// state before "Logging in…" with account.err.other; never a dead end.
// The auth port's token goes out as {t:"auth", token, tab} on the account
// line (net). An evicted tab (C1) sends nothing — no token refresh, no
// command — until "Play here" opens the line again (a new ident: this tab
// is the newest). A logout ("out", C3) forgets the account's ticket and
// plays as this tab's own guest (IdBook.ownGuest), re-idented on the line,
// back in the lobby. A password is passed to the port and never kept.
//   net:  {open(), send(m), reident()} — the account line (line.js); its
//         onDrop(lost) is wired to this.onDrop (wire.js)
//   book: IdBook; auth: the Auth port (src/ports/auth.js)
//   page: {useId(id), toLobby(), fresh(), playHere(), nick(n)} — what the page does
//         (players-admin T5: nick(n), the nick the relay keeps for the account;
//         owner 2026-12-21: admin(on), true only when the "ok" reply has admin:true —
//         every "ok" tells it again, so a reply without the flag hides; "out" hides)
import { errKey } from "./model.js";

const okTicket = (m) => typeof m.id === "string" && m.id !== "" && typeof m.key === "string" && m.key !== "";

export class AccountCommands {
  #model; #auth; #net; #book; #page;
  #prev = "guest";   // the state before "Logging in…"
  #commands; #replies; #authReplies; #events;

  constructor({ model, auth, net, book, page = {} }){
    this.#model = model; this.#auth = auth; this.#net = net; this.#book = book;
    this.#page = page;
    this.#commands = {
      open: () => this.#set({ form: true, notice: null }),
      cancel: () => this.#set({ form: false, notice: null }),
      google: () => this.#signIn(() => auth.signInGoogle()),
      login: ({ email, pass } = {}) => this.#signIn(() => auth.signInEmail(email, pass)),
      signup: ({ email, pass } = {}) => this.#signIn(() => auth.signUpEmail(email, pass)),
      reset: ({ email } = {}) => this.#ask(() => auth.resetPassword(email), "account.resetSent"),
      resend: () => this.#ask(() => auth.resendConfirm(), "account.confirmSent"),
      logout: () => this.#logout(),
      profile: () => net.send({ t: "profile" }),
      playHere: () => this.#playHere(),
    };
    this.#authReplies = {
      ok: (m) => this.#loggedIn(m),
      unverified: () => this.#set({ state: "unverified", notice: "account.confirmEmail", form: false }),
      bad: () => this.#refused("account.err.bad"),
      busy: () => this.#refused("account.err.busy"),
      off: () => this.#refused("account.err.off"),
      out: () => this.#loggedOut(),
    };
    this.#replies = {
      // an answer still on its way when the tab was evicted changes nothing
      auth: (m) => {
        if (!this.#evictedNow() && Object.hasOwn(this.#authReplies, m.k)) this.#authReplies[m.k](m);
      },
      profile: (m) => this.#set({ stats: m.p && m.p.stats ? m.p.stats : null }),
    };
    this.#events = {
      evicted: () => this.#evicted(),
      id: () => this.#idChanged(),
    };
    auth.onToken((token) => this.onToken(token), () => this.#stuck());
  }

  /** A panel command; an evicted tab only takes "Play here". */
  run(name, args){
    if (this.#evictedNow() && name !== "playHere") return;
    if (Object.hasOwn(this.#commands, name)) this.#commands[name](args);
  }

  /** The relay's {t:"auth"} / {t:"profile"} on the account line. */
  onReply(m){
    if (m && typeof m.t === "string" && Object.hasOwn(this.#replies, m.t)) this.#replies[m.t](m);
  }

  /** The id client's events: "evicted", "id". */
  onEvent(name){
    if (Object.hasOwn(this.#events, name)) this.#events[name]();
  }

  /** The auth port's token (null: signed out). */
  onToken(token){
    if (this.#evictedNow()) return;
    const S = this.#model.get();
    if (!token){
      if (S.state === "signingIn" || S.state === "unverified") this.#set({ state: "guest", notice: null });
      return;
    }
    if (S.state !== "account") this.#signingIn();
    this.#net.send({ t: "auth", token, tab: this.#book.tab() });
  }

  /** The account line lost these messages: a login that needs them ends. */
  onDrop(lost){
    if (Array.isArray(lost) && lost.length) this.#stuck();
  }

  #set(patch){ this.#model.set(patch); }
  // what the page does (a hook it does not have: nothing)
  #tell(name, ...args){
    if (typeof this.#page[name] === "function") this.#page[name](...args);
  }
  #evictedNow(){ return this.#model.get().state === "evicted"; }

  // a sign-in at the provider: its token comes through onToken
  #signIn(call){
    this.#signingIn();
    this.#settle(call, () => {}, (key) => this.#back(key));
  }
  #signingIn(){
    const now = this.#model.get().state;
    if (now !== "signingIn") this.#prev = now;
    this.#set({ state: "signingIn", notice: null });
  }
  #back(key){
    if (this.#model.get().state === "signingIn") this.#set({ state: this.#prev, notice: key });
  }
  // a login that will never be answered (an evicted tab stays silent)
  #stuck(){
    if (!this.#evictedNow()) this.#back("account.err.other");
  }
  // a mail from the provider (reset, confirm): a notice either way
  #ask(call, sent){
    this.#settle(call, () => this.#set({ notice: sent }), (key) => this.#set({ notice: key }));
  }
  #settle(call, done, failed){
    let p;
    try { p = Promise.resolve(call()); } catch (e){ p = Promise.reject(e); }
    p.then(done, (e) => failed(errKey(e && e.code)));
  }

  #logout(){
    this.#net.send({ t: "logout" });
    Promise.resolve().then(() => this.#auth.signOut()).catch(() => {});
  }

  #loggedIn(m){
    if (!okTicket(m)){ this.#refused("account.err.bad"); return; }
    this.#book.adopt({ id: m.id, key: m.key, kind: "account" });
    this.#set({ state: "account", notice: null, form: false });
    this.#tell("useId", m.id);
    if (typeof m.nick === "string") this.#tell("nick", m.nick);
    this.#tell("admin", m.admin === true);
  }
  #refused(key){
    const keep = this.#model.get().state === "account";
    this.#set({ state: keep ? "account" : "guest", notice: key });
  }
  // C3: the account's ticket goes; this tab's own guest (none: the
  // re-ident brings a new guest), back to the lobby
  #loggedOut(){
    const mine = this.#book.mine();
    if (mine && mine.kind === "account") this.#book.drop(mine.id);
    const guest = this.#book.ownGuest();
    const use = !!guest && this.#book.use(guest);
    if (!use) this.#book.useNone();
    this.#net.reident();
    this.#set({ state: "guest", notice: null, form: false, stats: null });
    this.#tell("admin", false);
    if (use) this.#tell("useId", guest);
    this.#tell("fresh");
    this.#tell("toLobby");
  }

  // C1: a newer tab of this id took over; nothing reconnects by itself
  #evicted(){
    if (this.#evictedNow()) return;
    this.#set({ state: "evicted", notice: "account.elsewhere", form: false });
    this.#tell("toLobby");
  }
  #playHere(){
    if (!this.#evictedNow()) return;
    const mine = this.#book.mine();
    this.#set({ state: mine && mine.kind === "account" ? "account" : "guest", notice: null });
    this.#net.open();
    this.#tell("playHere");
  }
  // the id client changed this tab's id (an expired account ticket)
  #idChanged(){
    const mine = this.#book.mine();
    if (this.#model.get().state === "account" && !(mine && mine.kind === "account"))
      this.#set({ state: "guest", notice: null, stats: null });
  }
}
