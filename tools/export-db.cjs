#!/usr/bin/env node
// tools/export-db.cjs — containers-login Task 12 (goal 8, C5): the whole game
// database as one plain JSON file, the JSON adapter's format, so it loads
// back with PAC_DATA=<file>. The nightly backup (Task 13) runs it.
//
//   node tools/export-db.cjs --url http://127.0.0.1:8787 --out file.json
//
// It pages every section through the relay's GET /export (admin Basic auth)
// until next is null and writes {v:1, squares, records, known, wallets,
// profiles?, kits?, missions?} through <out>.tmp and a rename. The relay serves the pages from
// its memory (the Firestore adapter's mirror): 0 Firestore reads.
//
// The admin password: PAC_ADMIN_PASS, else ~/.pacman-admin-pass, else the
// file named by PAC_ADMIN_PASS_FILE. Never an argument, never in a URL, never
// printed (error paths included).
// Exit codes: 0 ok, 1 bad usage or the file not written, 2 no password,
// 3 http error.
"use strict";
const nodeFs = require("node:fs");
const path = require("node:path");
const { EXPORT_PAGE_MAX } = require("../src/config/relay-numbers.cjs");

const VERSION = 1;
const SECTIONS = Object.freeze(["squares", "records", "known", "wallets"]);
const OPTIONAL = Object.freeze(["profiles", "kits", "hues", "missions"]);   // written only when not empty
const EXIT = Object.freeze({ OK: 0, FAIL: 1, NO_PASS: 2, HTTP: 3 });
const USAGE = "usage: node tools/export-db.cjs --url <relay url> --out <file.json>";

class ExitError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// ---- the arguments: one table entry per flag; anything else is refused
// (its value is never echoed: it could be a password typed by mistake)
const FLAGS = { "--url": "url", "--out": "out" };
function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = FLAGS[argv[i]];
    if (!Object.hasOwn(FLAGS, argv[i]) || i + 1 >= argv.length) throw new ExitError(EXIT.FAIL, USAGE);
    opts[key] = argv[i + 1];
  }
  if (!opts.url || !opts.out) throw new ExitError(EXIT.FAIL, USAGE);
  return opts;
}

// ---- the password: the first source that gives a non-empty one
const readTrim = (fs, file) => {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch (e) {
    return "";
  }
};
const PASS_SOURCES = [
  (env) => String(env.PAC_ADMIN_PASS || ""),
  (env, fs) => env.HOME ? readTrim(fs, path.join(env.HOME, ".pacman-admin-pass")) : "",
  (env, fs) => env.PAC_ADMIN_PASS_FILE ? readTrim(fs, env.PAC_ADMIN_PASS_FILE) : "",
];
function passwordOf(env, fs) {
  for (const source of PASS_SOURCES) {
    const pass = source(env, fs);
    if (pass) return pass;
  }
  throw new ExitError(EXIT.NO_PASS, "export-db: no admin password (PAC_ADMIN_PASS, ~/.pacman-admin-pass "
                                    + "or PAC_ADMIN_PASS_FILE)");
}

// ---- the pages: GET /export one section at a time, until next is null
const isPage = (p) => p !== null && typeof p === "object" && Array.isArray(p.items)
  && (p.next === null || typeof p.next === "string");

async function getPage(fetchFn, base, auth, section, after) {
  const u = new URL("/export", base);
  u.searchParams.set("section", section);
  u.searchParams.set("limit", String(EXPORT_PAGE_MAX));
  if (after !== null) u.searchParams.set("after", after);
  let res;
  try {
    res = await fetchFn(u, { headers: { authorization: auth } });
  } catch (e) {
    throw new ExitError(EXIT.HTTP, "export-db: cannot reach the relay (" + (e.cause ? e.cause.code : e.name) + ")");
  }
  if (res.status !== 200) throw new ExitError(EXIT.HTTP, "export-db: " + section + ": HTTP " + res.status);
  const page = await res.json().catch(() => null);
  if (!isPage(page)) throw new ExitError(EXIT.HTTP, "export-db: " + section + ": not an export page");
  return page;
}

async function readSection(fetchFn, base, auth, section) {
  const items = [];
  let after = null;
  do {
    const page = await getPage(fetchFn, base, auth, section, after);
    items.push(...page.items);
    after = page.next;
  } while (after !== null);
  // fromEntries defines own properties: a "__proto__" key stays a plain key
  return Object.fromEntries(items);
}

async function readAll(fetchFn, base, auth) {
  const data = { v: VERSION };
  for (const s of SECTIONS) data[s] = await readSection(fetchFn, base, auth, s);
  for (const s of OPTIONAL) {
    const t = await readSection(fetchFn, base, auth, s);
    if (Object.keys(t).length) data[s] = t;
  }
  return data;
}

// ---- the file: <out>.tmp, fsync, rename (a half-written file never has the name)
// final fix wave M1: the whole database, so owner-only (0o600, the umask
// may only take more away); a failed write or rename leaves no .tmp behind
async function writeAtomic(fs, file, data) {
  const tmp = file + ".tmp";
  try {
    await fs.promises.unlink(tmp).catch(() => {});   // a stale .tmp would keep its old mode
    const h = await fs.promises.open(tmp, "w", 0o600);
    try {
      await h.writeFile(JSON.stringify(data));
      await h.sync();
    } finally {
      await h.close();
    }
    await fs.promises.rename(tmp, file);
  } catch (e) {
    await fs.promises.unlink(tmp).catch(() => {});
    throw e;
  }
}

async function exportDb({ argv, env, fs = nodeFs, fetchFn = fetch, log = (m) => console.log(m) }) {
  const { url, out } = parseArgs(argv);
  const auth = "Basic " + Buffer.from("admin:" + passwordOf(env, fs), "utf8").toString("base64");
  const data = await readAll(fetchFn, url, auth);
  await writeAtomic(fs, out, data);
  log("export-db: wrote " + out + " (" + [...SECTIONS, ...OPTIONAL]
    .map((s) => s + " " + Object.keys(data[s] || {}).length).join(", ") + ")");
}

if (require.main === module) {
  exportDb({ argv: process.argv.slice(2), env: process.env }).then(
    () => { process.exitCode = EXIT.OK; },
    (e) => {
      // only our own messages are printed; they never hold the password
      console.error(e instanceof ExitError ? e.message : "export-db: failed (" + (e.code || e.name) + ")");
      process.exitCode = e instanceof ExitError ? e.code : EXIT.FAIL;
    });
}

module.exports = { exportDb, writeAtomic, EXIT };
