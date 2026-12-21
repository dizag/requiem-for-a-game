// login-side.cjs — the composition root's builder of login over the socket:
// firebaseOf (the auth port and the Firestore of this relay's Firebase
// settings, one app, or null), authOf (the auth port alone) and
// buildLoginSide (PlayerMove and AccountDesk).
/* containers-login Task 8. It reads no environment: the PAC_FIREBASE_*
   values come from net-server.js. Nothing of Firebase loads without a
   project (loadAdmin is called only then); the credential file's contents
   are never logged. buildLoginSide runs before the world's load: PlayerMove
   gets no grid and reads homes.grid at move time.
   players-admin Task 5: the nick (directory: nickOf, seedNick) and the bus's
   "accountTaken" / "loggedOut" (Task 9's visits). Final fix wave C2: gate
   (BanGate) refuses a banned account at login; none = nobody is banned.
   owner 2026-12-21: adminEmail (PAC_ADMIN_EMAIL, a comma-separated list)
   becomes an AdminIdentity; an owner's "ok" reply carries admin:true. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { openFirebase, loadFirebaseAdmin } = require("../firebase/firebase-app.cjs");
const { FirebaseAuth } = require("../auth/firebase-auth.cjs");
const { PlayerMove } = require("../identity/player-move.cjs");
const { AccountDesk } = require("../identity/account-desk.cjs");
const { AdminIdentity } = require("../admin/admin-identity.cjs");
const { cidTag, storeErr } = require("../util.cjs");

// { projectId, credentialsPath } -> {auth: FirebaseAuth, db, documentId} of
// ONE Firebase app (Task 9: the store takes db), or null when no project
function firebaseOf({ projectId, credentialsPath, fs, loadAdmin = loadFirebaseAdmin }) {
  if (!projectId) return null;
  const fb = openFirebase({ projectId, credentialsPath, fs, admin: loadAdmin() });
  return { auth: new FirebaseAuth({ auth: fb.auth }), db: fb.db, documentId: fb.documentId };
}

// { projectId, credentialsPath } -> FirebaseAuth, or null when no project
function authOf(settings) {
  const fb = firebaseOf(settings);
  return fb ? fb.auth : null;
}

function buildLoginSide({ auth, account, clock, homes, records, knowledge, wallets, vacancy, store, rooms,
                          clients, kits = null, hues = null, events = null, directory = null, gate = null,
                          adminEmail = "" }) {
  // economy Task 9: kits = KitBook, so a guest's paid kit moves at login
  const mover = new PlayerMove({ records, knowledge, wallets, homes, vacancy, store, rooms, clients,
                                 onStoreErr: storeErr, tagOf: cidTag, kits, hues, events });
  const accountDesk = new AccountDesk({ auth, tickets: account.tickets, sessions: account.sessions,
                                        profiles: account.profiles, mover, clock,
                                        tokenMax: N.TOKEN_MAX, perMin: N.AUTH_PER_MIN, ...nickHooks(directory, events),
                                        ...(gate ? { banned: (ws, uid) => gate.refuses(ws, uid) } : {}),
                                        ...ownerHook(adminEmail) });
  return { accountDesk };
}

// players-admin Task 5: AccountDesk's nick and bus hooks (none: its defaults)
function nickHooks(directory, events) {
  return {
    ...(directory ? { nickOf: (id) => directory.nickOf(id),
                      nickSeed: (id, firstName) => directory.seedNick(id, firstName) } : {}),
    ...(events ? { onTaken: (ws) => events.emit("accountTaken", ws),
                   onOut: (ws) => events.emit("loggedOut", ws) } : {}),
  };
}

// owner 2026-12-21: the owners' e-mails -> AccountDesk's isAdmin
function ownerHook(adminEmail) {
  const identity = new AdminIdentity({ email: adminEmail });
  return { isAdmin: (r) => identity.isAdmin(r) };
}

module.exports = { firebaseOf, authOf, buildLoginSide };
