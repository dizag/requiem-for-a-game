#!/usr/bin/env node
// tools/export-visits.cjs — players-admin Task 7: the visits, appended for
// good to a monthly JSONL file (one [id, visit] per line). The nightly backup
// (deploy/backup.sh) runs it after export-db; the files are never pruned.
//
//   node tools/export-visits.cjs --url http://relay:8766 \
//     --cursor /backups/visits.since --out /backups/visits-YYYY-MM.jsonl
//
// The cursor file holds the largest visit end (ms) already appended (none =
// 0). Ruling F7: a visit is written behind (the record queue flushes every
// PLAYERS_FLUSH_MS), so one that ended before the cursor may be stored after
// the last run; each run re-reads from cursor − VISITS_REREAD_FLUSHES ×
// PLAYERS_FLUSH_MS (GET /export?section=visits&since=..., paged by the
// composite "<end>|<id>" cursor until next is null) and appends only the
// visit ids not already in the --out file. The dedupe looks at the --out
// file only: a visit re-read just after a month turns over may stand in two
// month files; import-visits is idempotent by visit id, so a restore is the
// same.
//
// All pages are read first; a failed page leaves the file and the cursor as
// they were. The new cursor is written (tmp + rename) only after the append
// is synced. The password: as export-db (export-client.cjs), never printed.
// Exit codes: 0 ok, 1 bad usage / bad cursor / a failed write, 2 no
// password, 3 http error.
"use strict";
const nodeFs = require("node:fs");
const N = require("../src/config/relay-numbers.cjs");
const { EXIT, ExitError, passwordOf, basicAuth, getPage } = require("./export-client.cjs");
const { writeAtomic } = require("./export-db.cjs");

const WHO = "export-visits";
const USAGE = "usage: node tools/export-visits.cjs --url <relay url> --cursor <file> --out <file.jsonl>";
const REREAD_MS = N.VISITS_REREAD_FLUSHES * N.PLAYERS_FLUSH_MS;

// ---- the arguments: one table entry per flag; anything else is refused
// (its value is never echoed: it could be a password typed by mistake)
const FLAGS = { "--url": "url", "--cursor": "cursor", "--out": "out" };
function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    if (!Object.hasOwn(FLAGS, argv[i]) || i + 1 >= argv.length) throw new ExitError(EXIT.FAIL, USAGE);
    opts[FLAGS[argv[i]]] = argv[i + 1];
  }
  if (Object.values(FLAGS).some((k) => !opts[k])) throw new ExitError(EXIT.FAIL, USAGE);
  return opts;
}

// ---- the files: the cursor (a number of ms) and the ids already appended
const textOf = (fs, file) => {
  try { return fs.readFileSync(file, "utf8"); } catch (e) {
    if (e.code === "ENOENT") return "";
    throw new ExitError(EXIT.FAIL, WHO + ": cannot read " + file + " (" + (e.code || e.name) + ")");
  }
};
function cursorOf(fs, file) {
  const text = textOf(fs, file).trim();
  const end = text === "" ? 0 : Number(text);
  if (!Number.isFinite(end)) throw new ExitError(EXIT.FAIL, WHO + ": " + file + " is not a cursor (ms)");
  return end;
}
// a torn line (a crash mid-append) is skipped
const idOfLine = (line) => { try { return JSON.parse(line)[0]; } catch (e) { return null; } };
const idsIn = (text) => new Set(text.split("\n").filter(Boolean).map(idOfLine));

// ---- the pages: every visit with end > since, by end then id
async function readSince(fetchFn, base, auth, since) {
  const items = [];
  let after = null;
  do {
    const page = await getPage(fetchFn, base, auth, { section: "visits", limit: N.EXPORT_PAGE_MAX, since, after }, WHO);
    items.push(...page.items);
    after = page.next;
  } while (after !== null);
  return items;
}

// ---- the append: owner-only, synced before the cursor moves; a torn last
// line gets its own line end first
async function appendSynced(fs, file, lines, lead) {
  if (!lines.length) return;
  const h = await fs.promises.open(file, "a", 0o600);
  try {
    await h.writeFile(lead + lines.join("\n") + "\n");
    await h.sync();
  } finally {
    await h.close();
  }
}

async function exportVisits({ argv, env, fs = nodeFs, fetchFn = fetch, log = (m) => console.log(m) }) {
  const { url, cursor, out } = parseArgs(argv);
  const auth = basicAuth(passwordOf(env, fs, WHO));
  const end = cursorOf(fs, cursor);
  const items = await readSince(fetchFn, url, auth, Math.max(0, end - REREAD_MS));
  const had = textOf(fs, out);
  const seen = idsIn(had);
  const fresh = items.filter(([id]) => !seen.has(id) && seen.add(id));
  await appendSynced(fs, out, fresh.map((item) => JSON.stringify(item)), had && !had.endsWith("\n") ? "\n" : "");
  const next = items.reduce((m, [, v]) => Math.max(m, Number(v.end) || 0), end);
  if (next !== end) await writeAtomic(fs, cursor, next);
  log(WHO + ": appended " + fresh.length + " of " + items.length + " visits to " + out + "; cursor " + next);
}

if (require.main === module) {
  exportVisits({ argv: process.argv.slice(2), env: process.env }).then(
    () => { process.exitCode = EXIT.OK; },
    (e) => {
      // only our own messages are printed; they never hold the password
      console.error(e instanceof ExitError ? e.message : WHO + ": failed (" + (e.code || e.name) + ")");
      process.exitCode = e instanceof ExitError ? e.code : EXIT.FAIL;
    });
}

module.exports = { exportVisits, EXIT };
