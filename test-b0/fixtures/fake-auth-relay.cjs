// fake-auth-relay.cjs — a test preload (node --require) for a child relay:
// the relay's Firebase settings give a FakeAuth instead of firebase-admin,
// so the admin login (players-admin Task 2: the owner's verified Google
// token) can be tested end to end without Google. It changes no production
// file and reads no environment of its own: net-server.js still needs
// PAC_ADMIN_EMAIL. The store stays in memory (no db). The token table:
//   "tok-owner" -> owner@example.test, verified; anything else -> null.
"use strict";
const path = require("node:path");
const { FakeAuth } = require("../../server/auth/fake-auth.cjs");
const loginSide = require(path.join(__dirname, "..", "..", "server", "compose", "login-side.cjs"));

const auth = new FakeAuth({
  "tok-owner": { uid: "u-owner", verified: true, email: "owner@example.test", emailVerified: true },
});
loginSide.firebaseOf = () => ({ auth });
