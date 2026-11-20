// firebase-app.cjs — openFirebase: one named firebase-admin app per project
// ("pac-" + projectId) and its auth and Firestore. admin and fs are injected:
// admin = loadFirebaseAdmin() (or a fake with the same four functions). The
// service-account file is read only when credentialsPath is given (dev: a
// git-ignored path; a container: its secret); its contents are never logged.
// The emulator hosts (FIREBASE_AUTH_EMULATOR_HOST, FIRESTORE_EMULATOR_HOST)
// are read by firebase-admin itself, not here.
/* containers-login Task 4. The one place the app is opened, and the only
   server file that requires firebase-admin; the auth adapter gets {auth},
   the Firestore store (Task 9) gets db. firebase-admin 14 has only the
   modular API (no admin.auth() / admin.credential), so the caller passes
   loadFirebaseAdmin() rather than require("firebase-admin"). */
"use strict";

// firebase-admin's four functions openFirebase uses (and FieldPath, for the
// Firestore store's paged read, Task 9); required on call, so a relay on the
// fake adapter never loads firebase-admin
function loadFirebaseAdmin() {
  const { initializeApp, cert } = require("firebase-admin/app");
  const { getAuth } = require("firebase-admin/auth");
  const { getFirestore, FieldPath } = require("firebase-admin/firestore");
  return { initializeApp, cert, getAuth, getFirestore, FieldPath };
}

/* Task 8 (Task 4 review): JSON.parse's SyntaxError quotes a piece of its
   input — here a secret — so a bad file gets a generic message (no cause) */
function credentialsOf(credentialsPath, fs) {
  const text = fs.readFileSync(credentialsPath, "utf8");
  try { return JSON.parse(text); } catch {
    throw new Error("firebase credentials at " + credentialsPath + " are not valid JSON");
  }
}

function openFirebase({ projectId, credentialsPath, fs, admin }) {
  const options = { projectId };
  if (credentialsPath) options.credential = admin.cert(credentialsOf(credentialsPath, fs));
  const app = admin.initializeApp(options, "pac-" + projectId);
  // documentId: the doc-id field path the Firestore store orders its pages by
  return { auth: admin.getAuth(app), db: admin.getFirestore(app),
           documentId: () => admin.FieldPath.documentId() };
}

module.exports = { openFirebase, loadFirebaseAdmin };
