// fake-auth.cjs — FakeAuth: the auth port over a table
// { token: { uid, verified[, email, emailVerified, name] } }. An unknown token gives null. For tests and
// local play without Firebase.
/* containers-login Task 4. */
"use strict";
const { checkAuthResult } = require("./auth-port.cjs");

class FakeAuth {
  constructor(table) {
    this.table = new Map(Object.entries(table));
  }

  async verify(token) {
    return this.table.has(token) ? checkAuthResult(this.table.get(token)) : null;
  }
}

module.exports = { FakeAuth };
