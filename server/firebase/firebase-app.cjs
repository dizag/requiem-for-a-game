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

// firebase-admin's four functions openFirebase uses; required on call, so a
// relay on the fake adapter never loads firebase-admin
function loadFirebaseAdmin() {
  const { initializeApp, cert } = require("firebase-admin/app");
  const { getAuth } = require("firebase-admin/auth");
  const { getFirestore } = require("firebase-admin/firestore");
  return { initializeApp, cert, getAuth, getFirestore };
}

function openFirebase({ projectId, credentialsPath, fs, admin }) {
  const options = { projectId };
  if (credentialsPath) options.credential = admin.cert(JSON.parse(fs.readFileSync(credentialsPath, "utf8")));
  const app = admin.initializeApp(options, "pac-" + projectId);
  return { auth: admin.getAuth(app), db: admin.getFirestore(app) };
}

module.exports = { openFirebase, loadFirebaseAdmin };
