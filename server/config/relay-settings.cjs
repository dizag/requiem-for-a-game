// relay-settings.cjs — the relay numbers the admin page may change (owner
// 2026-12-13). Each one comes from: the admin's saved value (a small JSON
// file, PAC_SETTINGS), else its PAC_* env var (the tests use them), else
// numbers.js DEFAULTS. awayMs has no default of its own: it follows resumeMs.
// The file is read once at start; the relay restarts to use a new one.
// Pure but for readSaved / writeSaved (fs is passed in).
"use strict";

// field -> its numbers-table row (bounds, default) and its env var
const TUNE = Object.freeze({
  attackCoolMs: Object.freeze({ row: "ATTACK_COOL", env: "PAC_ATTACK_COOL" }),
  resumeMs:     Object.freeze({ row: "RESUME_MS",   env: "PAC_RESUME_MS" }),
  awayMs:       Object.freeze({ row: "RESUME_MS",   env: "PAC_AWAY_MS", follows: "resumeMs" }),
  lagCut:       Object.freeze({ row: "LAG_CUT",     env: "PAC_LAG_CUT" }),
  xcHoldMs:     Object.freeze({ row: "XC_HOLD",     env: "PAC_XC_HOLD" }),
});
const FIELDS = Object.freeze(Object.keys(TUNE));

// field -> [min, max] from the numbers table
const boundsOf = (table) => Object.fromEntries(FIELDS.map((f) => [f, [table[TUNE[f].row].min, table[TUNE[f].row].max]]));

const inBounds = (v, [min, max]) => Number.isInteger(v) && v >= min && v <= max;

// the saved values that are still good (unknown fields and bad values are dropped)
function cleanSaved(o, table) {
  const b = boundsOf(table), out = {};
  if (o && typeof o === "object" && !Array.isArray(o))
    for (const f of FIELDS) if (inBounds(o[f], b[f])) out[f] = o[f];
  return out;
}

// the saved file -> {field: value}; none, unreadable or bad -> {} (logged)
function readSaved(fs, path, table, log) {
  if (!path || !fs.existsSync(path)) return {};
  try { return cleanSaved(JSON.parse(fs.readFileSync(path, "utf8")), table); }
  catch (e) { log("[настройки] не чета " + path + ": " + e.message); return {}; }
}

// the numbers this relay runs with: saved, else env, else the default
// (awayMs: else what resumeMs came to)
function relayNumbersOf({ env, saved, defaults }) {
  const out = {};
  for (const f of FIELDS) {
    const { row, env: name, follows } = TUNE[f];
    const fallback = follows ? out[follows] : defaults[row];
    out[f] = Object.hasOwn(saved, f) ? saved[f] : Number(env[name] == null ? fallback : env[name]);
  }
  return out;
}

// an edit {field: value | null} -> why | null; null = back to env / default
const EDIT_CHECKS = [
  (e) => e && typeof e === "object" && !Array.isArray(e) ? null : "shape",
  (e) => Object.keys(e).length ? null : "empty",
  (e) => Object.keys(e).every((f) => Object.hasOwn(TUNE, f)) ? null : "field",
  (e, b) => Object.entries(e).every(([f, v]) => v === null || inBounds(v, b[f])) ? null : "range",
];
function checkEdit(edit, table) {
  const b = boundsOf(table);
  for (const c of EDIT_CHECKS) { const why = c(edit, b); if (why) return why; }
  return null;
}

// saved + an edit (checked) -> the new saved values
function merged(saved, edit) {
  const out = { ...saved };
  for (const [f, v] of Object.entries(edit)) { if (v === null) delete out[f]; else out[f] = v; }
  return out;
}

// write whole or not at all: a temp file, then rename
function writeSaved(fs, path, obj) {
  const tmp = path + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + "\n");
  fs.renameSync(tmp, path);
}

module.exports = { TUNE, FIELDS, boundsOf, cleanSaved, readSaved, relayNumbersOf, checkEdit, merged, writeSaved };
