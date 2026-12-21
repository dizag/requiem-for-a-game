// login-side.test.mjs — containers-login Task 8: the login side's wiring
// (server/compose/login-side.cjs): no Firebase settings load nothing of
// Firebase; with a project, the auth port is FirebaseAuth over a fake
// admin; the credential file's parse error never echoes the file; a login
// after the world's load moves the guest's square (PlayerMove reads
// homes.grid at move time). Real HomeSquares, MazeRecords, MapKnowledge,
// Vacancy, RoomRegistry and wallets on a memory store; FakeAuth.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { authOf, buildLoginSide } = require("../server/compose/login-side.cjs");
const { openFirebase } = require("../server/firebase/firebase-app.cjs");
const { FirebaseAuth } = require("../server/auth/firebase-auth.cjs");
const { FakeAuth } = require("../server/auth/fake-auth.cjs");
const { buildAccountSide } = require("../server/compose/account-side.cjs");
const { HomeSquares } = require("../server/world/home-squares.cjs");
const { MazeRecords } = require("../server/world/maze-records.cjs");
const { MapKnowledge } = require("../server/world/map-knowledge.cjs");
const { Vacancy } = require("../server/world/vacancy.cjs");
const { RoomRegistry } = require("../server/rooms/room-registry.cjs");
const { RelayEvents } = require("../server/events.cjs");
const { createWallets } = require("../relay-wallet.cjs");
const { openStore } = require("../relay-store.cjs");
const RelayNumbers = require("../src/config/relay-numbers.cjs");
const WORLD = require("../src/config/world.json");

const fakeAdmin = () => {
  const seen = { init: [], certs: [] };
  const admin = {
    initializeApp: (o, name) => { seen.init.push([o, name]); return { name }; },
    cert: (c) => { seen.certs.push(c); return { cred: true }; },
    getAuth: (app) => ({ authOf: app, verifyIdToken: async () => ({ uid: "u1", email_verified: true }) }),
    getFirestore: (app) => ({ dbOf: app }),
  };
  return { admin, seen };
};
const noFile = { readFileSync: () => { throw new Error("no file should be read"); } };

test("no Firebase project: auth is null and firebase-admin is never loaded", () => {
  let loads = 0;
  const auth = authOf({ projectId: "", credentialsPath: "/x.json", fs: noFile,
                        loadAdmin: () => { loads++; return fakeAdmin().admin; } });
  assert.equal(auth, null);
  assert.equal(loads, 0);
});

test("a Firebase project: FirebaseAuth over that project's app", async () => {
  const { admin, seen } = fakeAdmin();
  const auth = authOf({ projectId: "demo-pac", credentialsPath: "", fs: noFile, loadAdmin: () => admin });
  assert.ok(auth instanceof FirebaseAuth);
  assert.deepEqual(seen.init, [[{ projectId: "demo-pac" }, "pac-demo-pac"]]);
  assert.deepEqual(await auth.verify("tok"), { uid: "u1", verified: true, email: "", emailVerified: true, firstName: "" });
});

test("a credential file that is not JSON: a generic error, no fragment of the file", () => {
  const { admin } = fakeAdmin();
  const secret = '{"private_key": "-----BEGIN SECRET-abc123';
  const fs = { readFileSync: () => secret };
  assert.throws(() => openFirebase({ projectId: "p1", credentialsPath: "/run/secrets/fb.json", fs, admin }),
                (e) => {
                  assert.equal(e.message, "firebase credentials at /run/secrets/fb.json are not valid JSON");
                  assert.ok(!String(e.stack).includes("abc123"));
                  assert.equal(e.cause, undefined);
                  return true;
                });
});

function world() {
  const store = openStore(), events = new RelayEvents(), sockets = [];
  const quiet = () => () => {};
  const clock = { now: () => 1000, setInterval: () => ({ unref() {} }), clearInterval() {},
                  setTimeout: () => 0, clearTimeout() {} };
  const homes = new HomeSquares({ store, world: WORLD, rnd: () => 7, onStoreErr: quiet,
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr: quiet,
                                    homeSq: (cid) => homes.homeSq(cid) });
  const knowledge = new MapKnowledge({ homes, records, store, world: WORLD, onStoreErr: quiet,
                                       tagOf: (cid) => "tag-" + cid,
                                       socketsOf: (cid) => sockets.filter((s) => s.cid === cid) });
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  const rooms = new RoomRegistry({ endedMs: 0, clock });
  const vacancy = new Vacancy({ rooms, homes, records, knowledge, clock, resumeMs: 1000,
                                dropRoom: (r) => rooms.delete(r.code), tagOf: (cid) => "tag-" + cid,
                                clients: () => sockets });
  const wallets = createWallets(store, quiet);
  const account = buildAccountSide({ idKey: "t8-throwaway", rawIds: false, clock, idMax: 64, store,
                                     events });
  return { store, homes, records, knowledge, rooms, vacancy, wallets, sockets, clock, account };
}

test("login after the world's load moves the guest's square (grid read at move time)", async () => {
  const w = world();
  // built before load, as startServer builds it
  const { accountDesk } = buildLoginSide({
    auth: new FakeAuth({ tokV: { uid: "u1", verified: true } }), account: w.account, clock: w.clock,
    homes: w.homes, records: w.records, knowledge: w.knowledge, wallets: w.wallets, vacancy: w.vacancy,
    store: w.store, rooms: w.rooms, clients: () => w.sockets });
  w.homes.load([]);
  w.account.profiles.load({});
  const home = w.homes.placeHome("g-a");
  const ws = { cid: "g-a", kind: "guest", tab: "t1", readyState: 1, sent: [] };
  ws.send = (m) => ws.sent.push(JSON.parse(m));
  w.sockets.push(ws);
  w.account.sessions.claim("g-a", "t1", ws);
  await accountDesk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.equal(ws.sent.at(-1).k, "ok");
  assert.equal(ws.cid, "u1");
  assert.equal(w.homes.grid.homeOf("u1").code, home.code);
  assert.equal(w.homes.grid.homeOf("g-a"), null);
  assert.ok(w.account.profiles.isAccount("u1"), "the profile is ensured");
  const all = await w.store.loadAll();
  assert.equal(all.squares.find((s) => s.code === home.code).owner, "u1");
});

test("no auth: the desk answers off", async () => {
  const w = world();
  const { accountDesk } = buildLoginSide({ auth: null, account: w.account, clock: w.clock, homes: w.homes,
                                           records: w.records, knowledge: w.knowledge, wallets: w.wallets,
                                           vacancy: w.vacancy, store: w.store, rooms: w.rooms,
                                           clients: () => w.sockets });
  const ws = { cid: "g-a", kind: "guest", sent: [], send: (m) => ws.sent.push(JSON.parse(m)) };
  await accountDesk.onAuth(ws, { token: "t", tab: "t1" });
  assert.deepEqual(ws.sent, [{ t: "auth", k: "off" }]);
});

// final fix wave C2: buildLoginSide hands the ban gate to AccountDesk
test("buildLoginSide: a gate that refuses the uid stops the login", async () => {
  const w = world();
  const gate = { refuses: (ws, id) => id === "u1" };
  const { accountDesk } = buildLoginSide({
    auth: new FakeAuth({ tokV: { uid: "u1", verified: true } }), account: w.account, clock: w.clock,
    homes: w.homes, records: w.records, knowledge: w.knowledge, wallets: w.wallets, vacancy: w.vacancy,
    store: w.store, rooms: w.rooms, clients: () => w.sockets, gate });
  const ws = { cid: "g-a", kind: "guest", tab: "t1", readyState: 1, sent: [], close() { ws.closed = true; } };
  ws.send = (m) => ws.sent.push(JSON.parse(m));
  await accountDesk.onAuth(ws, { token: "tokV", tab: "t1" });
  assert.equal(ws.sent.at(-1).k, "banned");
  assert.equal(ws.closed, true);
  assert.equal(ws.cid, "g-a");
});
