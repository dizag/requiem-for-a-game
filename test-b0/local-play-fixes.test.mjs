// local-play-fixes.test.mjs — three things found playing the dev compose
// in a browser (2026-11-21): `/` can serve the game page (PAC_HOME_PAGE),
// a page opened after the e-mail was confirmed elsewhere rechecks it, and
// the lobby title follows the id after a login / logout.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createFirebaseAuth } from "../src/adapters/auth-firebase/firebase-auth.js";
import { createView } from "../src/app/lobby/view.js";

const require = createRequire(import.meta.url);
const http = require("http");
const fs = require("fs");
const { HttpRoutes } = require("../server/http/routes.cjs");
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { ".html": "text/html; charset=utf-8" };

const servers = [];
after(() => { for (const s of servers) s.close(); });
async function rootPage(home){
  const routes = new HttpRoutes({ root: ROOT, debugOpen: false, pass: "x", rooms: { values: () => [] },
                                  mime: MIME, fs, clock: { now: () => 0 }, home });
  const srv = http.createServer((req, res) => routes.handle(req, res));
  servers.push(srv);
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const res = await fetch("http://127.0.0.1:" + srv.address().port + "/");
  return { status: res.status, text: await res.text() };
}

test("`/` serves the game page by default and the home page when one is given", async () => {
  const game = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
  const admin = fs.readFileSync(path.join(ROOT, "admin.html"), "utf8");
  const def = await rootPage(undefined);
  assert.equal(def.status, 200);
  assert.equal(def.text, game);
  const got = await rootPage("/admin.html");
  assert.equal(got.status, 200);
  assert.equal(got.text, admin);
});

test("a restored unconfirmed user is rechecked at once; confirmed meanwhile -> a fresh token", async () => {
  let tokenCb = null;
  const calls = [];
  const user = {
    emailVerified: false,
    reload: async () => { calls.push("reload"); user.emailVerified = true; },
    getIdToken: async (force) => { calls.push(force ? "fresh" : "token"); return "tok"; },
  };
  const fb = { getAuth: () => ({ currentUser: user }), onIdTokenChanged: (a, cb) => { tokenCb = cb; } };
  const load = async (u) => (u.endsWith("firebase-app.js") ? { initializeApp: (c) => c } : fb);
  const a = createFirebaseAuth({ apiKey: "public" }, { load });
  const got = [];
  a.onToken((t) => got.push(t));
  await new Promise((r) => setTimeout(r, 0));
  await tokenCb(user);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(got, ["tok"]);
  assert.deepEqual(calls, ["token", "reload", "fresh"]);
});

test("a confirmed user is not rechecked", async () => {
  let tokenCb = null;
  const calls = [];
  const user = { emailVerified: true, reload: async () => { calls.push("reload"); },
                 getIdToken: async () => { calls.push("token"); return "tok"; } };
  const fb = { getAuth: () => ({}), onIdTokenChanged: (a, cb) => { tokenCb = cb; } };
  const load = async (u) => (u.endsWith("firebase-app.js") ? { initializeApp: (c) => c } : fb);
  createFirebaseAuth({}, { load }).onToken(() => {});
  await new Promise((r) => setTimeout(r, 0));
  await tokenCb(user);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls, ["token"]);
});

test("lobby view drawTitle changes only the title and the nick hint", () => {
  const h2 = { textContent: "ROOMS · YOU: OLD" };
  const nick = { placeholder: "old hint", value: "Ann" };
  const root = { querySelector: (s) => ({ h2, "#lobbyNick": nick })[s] || null,
                 addEventListener(){}, removeEventListener(){}, ownerDocument: {} };
  const view = createView(root, {});
  view.drawTitle({ title: "ROOMS · YOU: NEW", hint: "new hint" });
  assert.equal(h2.textContent, "ROOMS · YOU: NEW");
  assert.equal(nick.placeholder, "new hint");
  assert.equal(nick.value, "Ann");
});
