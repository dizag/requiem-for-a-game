// auth-port.test.mjs — containers-login Task 4: the auth port. verify(token)
// gives {uid, verified} or null and never throws. FakeAuth maps a table;
// FirebaseAuth keeps only uid and verified from a decoded token (email and
// name are dropped); openFirebase opens a named app from an injected admin.
// Fakes only: no firebase-admin here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { checkAuthResult } = require("../server/auth/auth-port.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const { FirebaseAuth } = require("../server/auth/firebase-auth.cjs");
const { openFirebase } = require("../server/firebase/firebase-app.cjs");

const decoded = (extra) => ({ uid: "u1", email: "x@y", name: "N", email_verified: false,
                              firebase: { sign_in_provider: "password" }, ...extra });
const NONE = { email: "", emailVerified: false, firstName: "" };
const firebaseWith = (verifyIdToken) => new FirebaseAuth({ auth: { verifyIdToken } });

test("checkAuthResult keeps only a well-formed {uid, verified}", () => {
  assert.deepEqual(checkAuthResult({ uid: "u", verified: true, extra: "x" }),
                   { uid: "u", verified: true, email: "", emailVerified: false, firstName: "" });
  for (const bad of [null, undefined, "u", {}, { uid: "", verified: true }, { uid: 3, verified: true },
                     { uid: "u", verified: "yes" }])
    assert.equal(checkAuthResult(bad), null);
});

test("fake auth maps tokens, unknown -> null", async () => {
  const a = new FakeAuth({ good: { uid: "u1", verified: true }, fresh: { uid: "u2", verified: false } });
  assert.deepEqual(await a.verify("good"), { ...NONE, uid: "u1", verified: true });
  assert.deepEqual(await a.verify("fresh"), { ...NONE, uid: "u2", verified: false });
  assert.equal(await a.verify("nope"), null);
  assert.equal(await a.verify("__proto__"), null);
  assert.equal(await a.verify(undefined), null);
});

test("firebase adapter keeps uid, verified, e-mail, verified e-mail, first name", async () => {
  const a = new FirebaseAuth({auth:{verifyIdToken: async () => ({uid:"u1", email:"x@y", name:"N", email_verified:false, firebase:{sign_in_provider:"google.com"}})}});
  assert.deepEqual(await a.verify("t"), {uid:"u1", verified:true, email:"x@y", emailVerified:false, firstName:"N"});
});

test("firebase adapter checks revocation: verifyIdToken(token, true)", async () => {
  const calls = [];
  const a = firebaseWith(async (...args) => { calls.push(args); return decoded({ email_verified: true }); });
  assert.deepEqual(await a.verify("tok"), { uid: "u1", verified: true, email: "x@y", emailVerified: true, firstName: "N" });
  assert.deepEqual(calls, [["tok", true]]);
});

test("unverified password account -> verified false", async () => {
  const a = firebaseWith(async () => decoded());
  assert.deepEqual(await a.verify("t"), { uid: "u1", verified: false, email: "x@y", emailVerified: false, firstName: "N" });
});

test("verifyIdToken throwing -> null", async () => {
  const a = firebaseWith(async () => { throw new Error("auth/id-token-revoked"); });
  assert.equal(await a.verify("t"), null);
  const sync = firebaseWith(() => { throw new Error("boom"); });
  assert.equal(await sync.verify("t"), null);
});

test("firebase adapter: a non-string or empty token -> null, never sent", async () => {
  let called = 0;
  const a = firebaseWith(async () => { called++; return decoded(); });
  for (const t of [undefined, null, 5, ""]) assert.equal(await a.verify(t), null);
  assert.equal(called, 0);
});

test("firebase adapter: a decoded token without a uid or firebase claim", async () => {
  assert.equal(await firebaseWith(async () => ({ email_verified: true })).verify("t"), null);
  assert.deepEqual(await firebaseWith(async () => ({ uid: "u", email_verified: true })).verify("t"),
                   { ...NONE, uid: "u", verified: true, emailVerified: true });
  assert.deepEqual(await firebaseWith(async () => ({ uid: "u" })).verify("t"), { ...NONE, uid: "u", verified: false });
});

function fakeAdmin() {
  const seen = { init: [], certs: [] };
  const app = { name: null };
  const admin = {
    cert: (sa) => { seen.certs.push(sa); return { cred: sa.project_id }; },
    initializeApp: (opts, name) => { seen.init.push([opts, name]); app.name = name; return app; },
    getAuth: (a) => ({ authOf: a }),
    getFirestore: (a) => ({ dbOf: a }),
  };
  return { admin, seen, app };
}

test("openFirebase: a named app per project, auth and db of that app", () => {
  const { admin, seen, app } = fakeAdmin();
  const fs = { readFileSync: () => { throw new Error("no file should be read"); } };
  const fb = openFirebase({ projectId: "demo-pac", fs, admin });
  assert.deepEqual(seen.init, [[{ projectId: "demo-pac" }, "pac-demo-pac"]]);
  assert.equal(fb.auth.authOf, app);
  assert.equal(fb.db.dbOf, app);
});

test("openFirebase: the credential is read from credentialsPath", () => {
  const { admin, seen } = fakeAdmin();
  const read = [];
  const fs = { readFileSync: (p, enc) => { read.push([p, enc]); return '{"project_id":"p1"}'; } };
  openFirebase({ projectId: "p1", credentialsPath: "/run/secrets/fb.json", fs, admin });
  assert.deepEqual(read, [["/run/secrets/fb.json", "utf8"]]);
  assert.deepEqual(seen.certs, [{ project_id: "p1" }]);
  assert.deepEqual(seen.init, [[{ projectId: "p1", credential: { cred: "p1" } }, "pac-p1"]]);
});

test("checkAuthResult: e-mail lower-cased and trimmed, first name of the name", () => {
  assert.deepEqual(checkAuthResult({ uid: "u", verified: true, email: " Owner@Example.TEST ", emailVerified: true,
                                     name: "Ana Maria Petrova" }),
                   { uid: "u", verified: true, email: "owner@example.test", emailVerified: true, firstName: "Ana" });
});

test("checkAuthResult: missing e-mail/name give empty fields", () => {
  assert.deepEqual(checkAuthResult({ uid: "u", verified: true }), { uid: "u", verified: true, ...NONE });
});

test("checkAuthResult: a non-string e-mail/name is empty, the result stays", () => {
  assert.deepEqual(checkAuthResult({ uid: "u", verified: true, email: 42, name: 7 }),
                   { uid: "u", verified: true, ...NONE });
  assert.equal(checkAuthResult({ uid: "u", verified: true, emailVerified: "true" }).emailVerified, false);
});

test("checkAuthResult: a long first name is cut to NICK_MAX", () => {
  assert.equal(checkAuthResult({ uid: "u", verified: true, name: "x".repeat(40) }).firstName.length, 20);
});

test("firebase adapter fills e-mail, verified e-mail and first name from the token", async () => {
  const a = firebaseWith(async () => ({ uid: "u", email: "a@b.test", email_verified: true, name: "Bo X",
                                        firebase: { sign_in_provider: "google.com" } }));
  assert.deepEqual(await a.verify("t"), { uid: "u", verified: true, email: "a@b.test", emailVerified: true, firstName: "Bo" });
});
