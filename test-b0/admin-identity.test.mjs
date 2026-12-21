// admin-identity.test.mjs — players-admin Task 2: AdminIdentity, the one
// answer to "is this verified token the owner?". The owner's e-mail is a
// throwaway test value; the real one lives only in the relay's environment.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { AdminIdentity } = require("../server/admin/admin-identity.cjs");
const OWNER = "owner@example.test";

test("the owner's verified e-mail is the admin", () => {
  const id = new AdminIdentity({ email: OWNER });
  assert.equal(id.on, true);
  assert.equal(id.isAdmin({ uid: "u1", verified: true, email: OWNER, emailVerified: true }), true);
});

test("another e-mail, an unverified e-mail, no result: not the admin", () => {
  const id = new AdminIdentity({ email: OWNER });
  assert.equal(id.isAdmin({ email: "other@example.test", emailVerified: true }), false);
  assert.equal(id.isAdmin({ email: OWNER, emailVerified: false }), false);
  assert.equal(id.isAdmin({ email: OWNER }), false, "emailVerified must be exactly true");
  assert.equal(id.isAdmin({ email: OWNER, emailVerified: "true" }), false);
  assert.equal(id.isAdmin(null), false);
  assert.equal(id.isAdmin(undefined), false);
});

test("no owner e-mail: off, and an empty e-mail never matches it", () => {
  const id = new AdminIdentity({ email: "" });
  assert.equal(id.on, false);
  assert.equal(id.isAdmin({ email: "", emailVerified: true }), false);
});

test("the owner's e-mail is compared trimmed and lower-cased", () => {
  const id = new AdminIdentity({ email: "  Owner@Example.TEST " });
  assert.equal(id.isAdmin({ email: OWNER, emailVerified: true }), true);
  assert.equal(new AdminIdentity({}).on, false);
});

// owner 2026-12-21: PAC_ADMIN_EMAIL is a comma-separated list (the owner's two accounts)
test("one e-mail in the list works as before", () => {
  const id = new AdminIdentity({ email: "a@example.com" });
  assert.equal(id.on, true);
  assert.equal(id.isAdmin({ email: "a@example.com", emailVerified: true }), true);
  assert.equal(id.isAdmin({ email: "b@example.com", emailVerified: true }), false);
});

test("two e-mails: either one is the admin, verified only", () => {
  const id = new AdminIdentity({ email: "a@example.com,b@example.com" });
  assert.equal(id.isAdmin({ email: "a@example.com", emailVerified: true }), true);
  assert.equal(id.isAdmin({ email: "b@example.com", emailVerified: true }), true);
  assert.equal(id.isAdmin({ email: "c@example.com", emailVerified: true }), false);
  assert.equal(id.isAdmin({ email: "b@example.com", emailVerified: false }), false);
  assert.equal(id.isAdmin({ email: "a@example.com,b@example.com", emailVerified: true }), false, "never the raw list");
});

test("spaces and upper case in the list are trimmed and lower-cased", () => {
  const id = new AdminIdentity({ email: "  A@Example.COM ,  b@EXAMPLE.com  " });
  assert.equal(id.isAdmin({ email: "a@example.com", emailVerified: true }), true);
  assert.equal(id.isAdmin({ email: " B@example.com ", emailVerified: true }), true);
});

test("empty entries are dropped; a list of only commas or an empty string is off", () => {
  const id = new AdminIdentity({ email: ",a@example.com,, ,b@example.com," });
  assert.equal(id.on, true);
  assert.equal(id.isAdmin({ email: "", emailVerified: true }), false);
  assert.equal(id.isAdmin({ email: "b@example.com", emailVerified: true }), true);
  for (const email of ["", " ", ",", " , ,"]) {
    const off = new AdminIdentity({ email });
    assert.equal(off.on, false, JSON.stringify(email));
    assert.equal(off.isAdmin({ email: "", emailVerified: true }), false);
  }
});
