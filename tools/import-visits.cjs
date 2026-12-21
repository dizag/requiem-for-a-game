#!/usr/bin/env node
// tools/import-visits.cjs — players-admin Task 7: a monthly visits file of
// tools/export-visits.cjs (one [id, visit] per line) back into Firestore's
// "visits" collection.
//
//   PAC_FIREBASE_PROJECT=<id> [PAC_FIREBASE_CREDENTIALS=<file>] \
//     node tools/import-visits.cjs --in visits-YYYY-MM.jsonl [--confirm]
//
// Idempotent through the visit id (ruling F7): a visit's doc id is its id,
// so a run again (or a visit in two month files) writes the same doc. A
// stored visit keeps only its tab's tag (the id's last part), so the tag is
// put back from the id and the id the record makes must be the line's id,
// else the file is refused (line number) and nothing is written. A torn line
// (a crash mid-append) is skipped and counted.
//
// Budget-aware like import-db: more visits than today's import share is
// refused before anything is written; each write books the daily
// WriteBudget ("account") first, and a refused one stops the import (run it
// again tomorrow: it writes the same docs). Without --confirm it only says
// how many it would write. Nothing here prints a visit (an IP).
// Exit codes: 0 ok, 1 bad usage / bad file / a failed write, 2 no project,
// 3 over the budget.
"use strict";
const nodeFs = require("node:fs");
const { visitId } = require("../server/players/visit-keys.cjs");
const { importShare } = require("./import-db.cjs");

const EXIT = Object.freeze({ OK: 0, FAIL: 1, NO_PROJECT: 2, BUDGET: 3 });
const WHO = "import-visits";
const USAGE = "usage: node tools/import-visits.cjs --in <visits.jsonl> [--confirm]";

class ExitError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

// ---- the arguments: a value flag or a switch; anything else is refused (never echoed)
const VALUE_FLAGS = { "--in": "in" };
const SWITCHES = { "--confirm": "confirm" };
function parseArgs(argv) {
  const opts = { confirm: false };
  for (let i = 0; i < argv.length; i++) {
    if (Object.hasOwn(SWITCHES, argv[i])) { opts[SWITCHES[argv[i]]] = true; continue; }
    if (!Object.hasOwn(VALUE_FLAGS, argv[i]) || i + 1 >= argv.length) throw new ExitError(EXIT.FAIL, USAGE);
    opts[VALUE_FLAGS[argv[i]]] = argv[++i];
  }
  if (!opts.in) throw new ExitError(EXIT.FAIL, USAGE);
  return opts;
}

// ---- the file: [id, visit] lines -> Map id -> visit (with its tab tag back)
const parsed = (line) => { try { return JSON.parse(line); } catch (e) { return undefined; } };
const tagOf = (id) => id.slice(id.lastIndexOf("~") + 1);
function visitOf(item) {
  if (!Array.isArray(item) || typeof item[0] !== "string" || item[1] === null || typeof item[1] !== "object") return null;
  const [id, v] = item;
  const visit = { ...v, tab: tagOf(id) };
  try { return visitId(visit) === id ? visit : null; } catch (e) { return null; }
}
function readVisits(fs, file) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch (e) {
    throw new ExitError(EXIT.FAIL, WHO + ": cannot read " + file + " (" + (e.code || e.name) + ")");
  }
  const visits = new Map();
  let torn = 0;
  text.split("\n").forEach((line, i) => {
    if (!line.trim()) return;
    const item = parsed(line);
    if (item === undefined) { torn++; return; }
    const visit = visitOf(item);
    if (visit === null) throw new ExitError(EXIT.FAIL, WHO + ": " + file + ": line " + (i + 1) + " is not a visit of its id");
    visits.set(item[0], visit);
  });
  return { visits, torn };
}

// the relay's own Firebase wiring: the visits collection and a daily budget
function openFirestoreTarget({ projectId, credentialsPath }, fs) {
  const { openFirebase, loadFirebaseAdmin } = require("../server/firebase/firebase-app.cjs");
  const { firestoreVisitRecord } = require("../server/players/visit-record.cjs");
  const { dailyBudget } = require("../server/store/daily-budget.cjs");
  const fb = openFirebase({ projectId, credentialsPath, fs, admin: loadFirebaseAdmin() });
  return { record: firestoreVisitRecord({ db: fb.db, documentId: fb.documentId }),
           budget: dailyBudget({ clock: { now: () => Date.now() }, log: (m) => console.log(m) }) };
}

async function importVisits({ argv, env, fs = nodeFs, log = (m) => console.log(m),
                              openTarget = (settings) => openFirestoreTarget(settings, fs) }) {
  const opts = parseArgs(argv);
  const { visits, torn } = readVisits(fs, opts.in);
  const what = visits.size + " visits" + (torn ? " (" + torn + " torn lines skipped)" : "");
  if (visits.size > importShare()) {
    throw new ExitError(EXIT.BUDGET, WHO + ": " + what + ": over today's import share of " + importShare() + " writes; nothing written");
  }
  const projectId = String(env.PAC_FIREBASE_PROJECT || "");
  if (!projectId) throw new ExitError(EXIT.NO_PROJECT, WHO + ": no PAC_FIREBASE_PROJECT");
  if (!opts.confirm) { log(WHO + ": would write " + what + ". Add --confirm to write it."); return; }
  const { record, budget } = openTarget({ projectId, credentialsPath: String(env.PAC_FIREBASE_CREDENTIALS || "") });
  let done = 0;
  for (const visit of visits.values()) {
    if (!budget.take(1, "account")) {
      throw new ExitError(EXIT.BUDGET, WHO + ": stopped after " + done + " of " + visits.size + " (today's budget); run it again tomorrow");
    }
    await record.append(visit).catch((e) => {
      throw new ExitError(EXIT.FAIL, WHO + ": stopped after " + done + " of " + visits.size + " (" + (e.code || e.name) + "); run it again");
    });
    done++;
  }
  log(WHO + ": wrote " + what);
}

if (require.main === module) {
  importVisits({ argv: process.argv.slice(2), env: process.env }).then(
    () => process.exit(EXIT.OK),
    (e) => {
      // only our own messages are printed; they never hold a secret or a visit
      console.error(e instanceof ExitError ? e.message : WHO + ": failed (" + (e.code || e.name) + ")");
      process.exit(e instanceof ExitError ? e.code : EXIT.FAIL);
    });
}

module.exports = { importVisits, EXIT };
