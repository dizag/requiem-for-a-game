// firebase-emulator.test.mjs — containers-login Task 4: the auth adapter
// against the Firebase emulators. Gated: it runs only when both emulator
// hosts are set (firebase-admin reads them itself), else it is skipped.
// It never starts the emulators. Task 14 adds the Firestore cases here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const on = process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST;
const SKIP = "skipped: set FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST";
const PROJECT = process.env.GCLOUD_PROJECT || "demo-pac";

test("emulator: real token verifies", {skip: on ? false : SKIP}, async () => {
  const fs = require("node:fs");
  const { openFirebase, loadFirebaseAdmin } = require("../server/firebase/firebase-app.cjs");
  const { FirebaseAuth } = require("../server/auth/firebase-auth.cjs");
  const fb = openFirebase({ projectId: PROJECT, fs, admin: loadFirebaseAdmin() });
  const email = "t" + Date.now() + "@pac.test", password = "secret-" + Date.now();
  const user = await fb.auth.createUser({ email, password, emailVerified: true });
  try {
    const url = "http://" + process.env.FIREBASE_AUTH_EMULATOR_HOST +
                "/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key";
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" },
                                   body: JSON.stringify({ email, password, returnSecureToken: true }) });
    assert.equal(res.status, 200);
    const { idToken } = await res.json();
    const auth = new FirebaseAuth({ auth: fb.auth });
    assert.deepEqual(await auth.verify(idToken), { uid: user.uid, verified: true });
    assert.equal(await auth.verify(idToken + "x"), null);
  } finally {
    await fb.auth.deleteUser(user.uid);
  }
});
