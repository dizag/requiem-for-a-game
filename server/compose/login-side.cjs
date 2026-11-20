// login-side.cjs — the composition root's builder of login over the socket:
// authOf (the auth port of this relay's Firebase settings, or null) and
// buildLoginSide (PlayerMove and AccountDesk).
/* containers-login Task 8. It reads no environment: the PAC_FIREBASE_*
   values come from net-server.js. Nothing of Firebase loads without a
   project (loadAdmin is called only then); the credential file's contents
   are never logged. buildLoginSide runs before the world's load: PlayerMove
   gets no grid and reads homes.grid at move time. */
"use strict";
const N = require("../../src/config/relay-numbers.cjs");
const { openFirebase, loadFirebaseAdmin } = require("../firebase/firebase-app.cjs");
const { FirebaseAuth } = require("../auth/firebase-auth.cjs");
const { PlayerMove } = require("../identity/player-move.cjs");
const { AccountDesk } = require("../identity/account-desk.cjs");
const { cidTag, storeErr } = require("../util.cjs");

// { projectId, credentialsPath } -> FirebaseAuth, or null when no project
function authOf({ projectId, credentialsPath, fs, loadAdmin = loadFirebaseAdmin }) {
  if (!projectId) return null;
  const fb = openFirebase({ projectId, credentialsPath, fs, admin: loadAdmin() });
  return new FirebaseAuth({ auth: fb.auth });
}

function buildLoginSide({ auth, account, clock, homes, records, knowledge, wallets, vacancy, store, rooms,
                          clients }) {
  const mover = new PlayerMove({ records, knowledge, wallets, homes, vacancy, store, rooms, clients,
                                 onStoreErr: storeErr, tagOf: cidTag });
  const accountDesk = new AccountDesk({ auth, tickets: account.tickets, sessions: account.sessions,
                                        profiles: account.profiles, mover, clock,
                                        tokenMax: N.TOKEN_MAX, perMin: N.AUTH_PER_MIN });
  return { accountDesk };
}

module.exports = { authOf, buildLoginSide };
