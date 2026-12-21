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

// containers-login Task 9: the Firestore store against the emulator — a
// put, a commit and a profile with an undefined history x/y are written,
// and a second store reads them back
test("emulator: the Firestore store writes and reads back", {skip: on ? false : SKIP}, async () => {
  const fs = require("node:fs");
  const { openFirebase, loadFirebaseAdmin } = require("../server/firebase/firebase-app.cjs");
  const { openStore } = require("../relay-store.cjs");
  const fb = openFirebase({ projectId: PROJECT + "-store", fs, admin: loadFirebaseAdmin() });
  const quiet = () => {};
  const pid = "t" + Date.now(), x = Date.now() % 100000;
  const profile = { lastSeen: 1, stats: { games: 1, wins: 0, deaths: 0, conquests: 0, defended: 0,
                    transitsPaid: 0, transitsEarned: 0 },
                    history: [{ code: "R" + pid, x: undefined, y: undefined, kind: "win", at: 2 }], achievements: [] };
  const s = openStore({ db: fb.db, documentId: fb.documentId, log: quiet });
  await s.loadAll();
  await s.putSquare({ x, y: -7, code: "S" + pid });
  await s.putProfile(pid, profile);
  await s.commit([{ k: "record", rec: { code: "R" + pid, cid: pid, snap: { data: [[1, 2], [3]] } } },
                  { k: "points", pid, delta: 4, why: "test" }]);
  await s.close();
  const s2 = openStore({ db: fb.db, documentId: fb.documentId, log: quiet });
  const d = await s2.loadAll();
  assert.ok(d.squares.some((sq) => sq.x === x && sq.y === -7));
  assert.deepEqual(d.records.find((r) => r.code === "R" + pid).snap.data, [[1, 2], [3]]);
  assert.equal(d.wallets[pid], 4);
  assert.deepEqual((await s2.getProfile(pid)).history, [{ code: "R" + pid, kind: "win", at: 2 }]);
  await s2.close();
});

// containers-login Task 14: the whole login path over a real relay — a
// relay process on the emulators (PAC_FIREBASE_PROJECT = the emulator's
// project, temp HOME, no secret), then tools/dev-smoke.cjs against it:
// ident, auth -> ok, profile -> not null
test("emulator: ident + auth + profile over a real relay", {skip: on ? false : SKIP}, async () => {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), net = require("node:net");
  const { spawn } = require("node:child_process");
  const { devSmoke } = require("../tools/dev-smoke.cjs");
  const port = await new Promise((res) => {
    const s = net.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
  });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "pac-relay-"));
  const env = { PATH: process.env.PATH, HOME: home, PAC_PORT: String(port), PAC_FIREBASE_PROJECT: PROJECT,
                FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
                FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST,
                METADATA_SERVER_DETECTION: "none" };   // no probe of Google's metadata server
  const relay = spawn(process.execPath, [path.join(import.meta.dirname, "..", "net-server.js")],
                      { env, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  relay.stderr.on("data", (b) => { out += b; });
  try {
    await new Promise((res, rej) => {
      relay.stdout.on("data", (b) => { out += b; if (out.includes("HOST SERVER")) res(); });
      relay.on("exit", (c) => rej(new Error("relay exited " + c + ": " + out)));
    });
    const lines = [];
    await devSmoke({ argv: ["--url", "ws://127.0.0.1:" + port + "/room", "--project", PROJECT],
                     env: process.env, log: (m) => lines.push(m) });
    assert.deepEqual(lines, ["ok"]);
  } finally {
    relay.kill();
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// players-admin Task 12: the Firestore visit record against the emulator.
// since() orders by end then documentId with the "<end>|<id>" cursor; page()
// is a documentId range, newest first, with the "before" cursor, and a pid
// that is a prefix of another pid sees only its own. The emulator does not
// check indexes: on the live project both queries need only the automatic
// single-field indexes (docs/server.md, "Firestore indexes").
// page() is a todo: the emulator (firebase-tools in deploy/Dockerfile.emulators)
// refuses orderBy(documentId(), "desc") with "Firestore does not support
// descending key scans" (code 9). Whether the live project accepts it is not
// proven yet (players-admin Task 12 report); until then this case reports but
// does not fail the run.
async function visitRecord(tag) {
  const fs = require("node:fs");
  const { openFirebase, loadFirebaseAdmin } = require("../server/firebase/firebase-app.cjs");
  const { firestoreVisitRecord } = require("../server/players/visit-record.cjs");
  const fb = openFirebase({ projectId: PROJECT + "-visits-" + tag + Date.now(), fs, admin: loadFirebaseAdmin() });
  const rec = firestoreVisitRecord({ db: fb.db, documentId: fb.documentId });
  const v = (pid, start, end, tab) => ({ pid, kind: "guest", nick: "n", ip: "1.2.3.4", country: "BG", city: "Sofia",
                                          start, end, ms: end - start, tab });
  await rec.append(v("u-ab", 100, 500, "t1"));
  await rec.append(v("u-ab", 200, 400, "t2"));
  await rec.append(v("u-ab", 300, 400, "t3"));
  await rec.append(v("u-abc", 250, 450, "t4"));
  return rec;
}

test("emulator: the Firestore visit record exports by end, then id", {skip: on ? false : SKIP}, async () => {
  const rec = await visitRecord("s");
  const s1 = await rec.since(400, null, 1);
  assert.deepEqual(s1.items.map((x) => x.end), [450]);
  const s2 = await rec.since(400, s1.next, 1);
  assert.deepEqual(s2.items.map((x) => x.end), [500]);
  const s3 = await rec.since(400, s2.next, 1);
  assert.deepEqual(s3.items, []);
  assert.equal(s3.next, null);
  const all = await rec.since(0, null, 10);
  assert.deepEqual(all.items.map((x) => x.start), [200, 300, 250, 100], "end, then documentId");
  assert.equal(all.items[0].tab, undefined, "the tab token is not stored");
});

test("emulator: the Firestore visit record pages one pid, newest first",
     {skip: on ? false : SKIP, todo: "the emulator refuses descending key scans"}, async () => {
  const rec = await visitRecord("p");
  const p1 = await rec.page("u-ab", null, 2);
  assert.deepEqual(p1.items.map((x) => x.start), [300, 200]);
  assert.equal(p1.next, p1.items[1].id);
  const p2 = await rec.page("u-ab", p1.next, 2);
  assert.deepEqual(p2.items.map((x) => x.start), [100]);
  assert.equal(p2.next, null);
  assert.deepEqual((await rec.page("u-abc", null, 5)).items.map((x) => x.pid), ["u-abc"]);
});
