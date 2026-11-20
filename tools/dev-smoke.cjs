#!/usr/bin/env node
// tools/dev-smoke.cjs — containers-login Task 14 (goal 7): the login path of
// the dev compose (deploy/compose.dev.yml) end to end, on the emulators.
//
//   node tools/dev-smoke.cjs --url ws://127.0.0.1:8787/room
//        [--auth 127.0.0.1:9099] [--project demo-pacman]
//
// 1. a verified user on the auth emulator, through its REST API (created
//    with the emulator's admin token, then signed in -> an ID token);
// 2. the relay's socket: {t:"ident", tab}, then {t:"auth", token, tab};
// 3. the auth reply must be k "ok"; 4. {t:"profile"} must give a profile.
// Prints "ok" and exits 0. --auth defaults to FIREBASE_AUTH_EMULATOR_HOST,
// else the emulator's port in firebase.json. Only for a demo- project: the
// emulator's REST API takes any key, a real project would not, and the tool
// refuses one. The emulator signs in only on the project it was started
// with (--project), so --project must be that one. The test user's e-mail,
// password and token are never printed.
// Exit codes: 0 ok, 1 bad usage, 3 a step failed.
"use strict";
const crypto = require("node:crypto");
const { SMOKE_STEP_MS } = require("../src/config/relay-numbers.cjs");

const EXIT = Object.freeze({ OK: 0, FAIL: 1, STEP: 3 });
const USAGE = "usage: node tools/dev-smoke.cjs --url <ws relay url> [--auth <host:port>] [--project <demo-id>]";
const DEFAULTS = Object.freeze({ auth: "127.0.0.1:9099", project: "demo-pacman" });   // firebase.json, compose
const EMU_KEY = "demo-key";      // the auth emulator takes any API key
const EMU_ADMIN = "Bearer owner";   // the auth emulator's admin token

class ExitError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const fail = (step, why) => new ExitError(EXIT.STEP, "dev-smoke: " + step + ": " + why);

// ---- the arguments: one table entry per flag; anything else is refused
// (its value is never echoed)
const FLAGS = { "--url": "url", "--auth": "auth", "--project": "project" };
function parseArgs(argv, env) {
  const opts = { auth: env.FIREBASE_AUTH_EMULATOR_HOST || DEFAULTS.auth, project: DEFAULTS.project };
  for (let i = 0; i < argv.length; i += 2) {
    if (!Object.hasOwn(FLAGS, argv[i]) || i + 1 >= argv.length) throw new ExitError(EXIT.FAIL, USAGE);
    opts[FLAGS[argv[i]]] = argv[i + 1];
  }
  if (!opts.url || !/^demo-/.test(opts.project)) throw new ExitError(EXIT.FAIL, USAGE);
  return opts;
}

// ---- step 1: the auth emulator's REST API
async function post(fetchFn, url, body, headers = {}) {
  let res;
  try {
    res = await fetchFn(url, { method: "POST", body: JSON.stringify(body),
                               headers: { "content-type": "application/json", ...headers },
                               signal: AbortSignal.timeout(SMOKE_STEP_MS) });
  } catch (e) {
    throw fail("auth emulator", "cannot reach it (" + (e.cause ? e.cause.code : e.name) + ")");
  }
  if (res.status !== 200) throw fail("auth emulator", "HTTP " + res.status);
  return res.json();
}

async function verifiedToken(fetchFn, { auth, project }) {
  const base = "http://" + auth + "/identitytoolkit.googleapis.com/v1/";
  const email = "smoke-" + crypto.randomBytes(6).toString("hex") + "@pac.test";
  const password = crypto.randomBytes(12).toString("hex");
  await post(fetchFn, base + "projects/" + project + "/accounts",
             { email, password, emailVerified: true }, { authorization: EMU_ADMIN });
  const inn = await post(fetchFn, base + "accounts:signInWithPassword?key=" + EMU_KEY,
                         { email, password, returnSecureToken: true });
  if (typeof inn.idToken !== "string") throw fail("auth emulator", "no ID token");
  return inn.idToken;
}

// ---- steps 2-4: the relay's socket, one request and its reply at a time
function openSocket(WebSocketImpl, url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocketImpl(url);
    const replies = [];    // the parsed messages not yet asked for
    const asks = [];       // {t, resolve} for a reply of type t
    ws.on("message", (buf) => {
      let m;
      try { m = JSON.parse(String(buf)); } catch { return; }
      const i = asks.findIndex((a) => a.t === m.t);
      if (i >= 0) asks.splice(i, 1)[0].resolve(m); else replies.push(m);
    });
    ws.on("open", () => resolve({ ws, ask: (msg) => ask(ws, replies, asks, msg) }));
    ws.on("error", (e) => reject(fail("relay", "cannot connect (" + (e.code || e.name) + ")")));
  });
}

// send msg; the first reply of the same type, or a failure after SMOKE_STEP_MS
function ask(ws, replies, asks, msg) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(fail(msg.t, "no reply")), SMOKE_STEP_MS);
    const done = (m) => { clearTimeout(timer); resolve(m); };
    const i = replies.findIndex((m) => m.t === msg.t);
    if (i >= 0) { done(replies.splice(i, 1)[0]); return; }
    asks.push({ t: msg.t, resolve: done });
    ws.send(JSON.stringify(msg));
  });
}

// the reply checks, one per step: null = passed, else why not
const CHECKS = {
  ident: (m) => (["ok", "new"].includes(m.k) ? null : "k " + m.k),
  auth: (m) => (m.k === "ok" ? null : "k " + m.k),
  profile: (m) => (m.p != null ? null : "no profile"),
};
async function step(sock, msg) {
  const why = CHECKS[msg.t](await sock.ask(msg));
  if (why) throw fail(msg.t, why);
}

async function devSmoke({ argv, env, fetchFn = fetch, WebSocketImpl = require("ws"), log = (m) => console.log(m) }) {
  const opts = parseArgs(argv, env);
  const token = await verifiedToken(fetchFn, opts);
  const tab = "smoke-" + crypto.randomBytes(4).toString("hex");
  const sock = await openSocket(WebSocketImpl, opts.url);
  try {
    await step(sock, { t: "ident", tab });
    await step(sock, { t: "auth", token, tab });
    await step(sock, { t: "profile" });
  } finally {
    sock.ws.close();
  }
  log("ok");
}

if (require.main === module) {
  devSmoke({ argv: process.argv.slice(2), env: process.env }).then(
    () => { process.exitCode = EXIT.OK; },
    (e) => {
      // only our own messages are printed; they never hold the token
      console.error(e instanceof ExitError ? e.message : "dev-smoke: failed (" + (e.code || e.name) + ")");
      process.exitCode = e instanceof ExitError ? e.code : EXIT.FAIL;
    });
}

module.exports = { devSmoke, EXIT };
