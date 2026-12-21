// players-privacy.test.mjs — players-admin Task 12: a static check that the
// players, geo and admin-login modules log no e-mail, token, Google name or
// full address, and that no real e-mail address is in the repo's files.
//   - every log(...) / console.*(...) call in the scanned files: its argument
//     code (string literals dropped, template ${} parts kept) names no email,
//     token or name, and a bare ip / addr only inside maskIp(...);
//   - git ls-files: no file holds a webmail address (the tests use
//     owner@example.test).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const inDir = (d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith(".cjs")).map((f) => d + "/" + f);
const FILES = [...inDir("server/players"), ...inDir("server/geo"),
               "server/admin/admin-identity.cjs", "server/admin/admin-players-desk.cjs"];

// the argument text of each call that starts at `at` (the index of its "(")
function argsAt(src, at) {
  let depth = 0;
  for (let i = at; i < src.length; i++) {
    if (src[i] === "(") depth++;
    else if (src[i] === ")" && --depth === 0) return src.slice(at + 1, i);
  }
  return src.slice(at + 1);
}

// code only: '...' and "..." go, a template keeps its ${...} parts
const codeOf = (args) => args
  .replace(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"/g, '""')
  .replace(/`(?:\\.|[^`\\])*`/g, (t) => (t.match(/\$\{[^}]*\}/g) || []).join(" "));

const LOG_CALL = /(?:\bconsole\.[a-z]+|(?:^|[^.\w])log|\.log|\bwarn|\berror)\s*\(/g;

function logCalls(src) {
  const out = [];
  for (const m of src.matchAll(LOG_CALL)) {
    const open = m.index + m[0].length - 1;
    out.push({ line: src.slice(0, m.index).split("\n").length, code: codeOf(argsAt(src, open)) });
  }
  return out;
}

// what a log argument may not name; an error's own .name is not a person's name
const LEAKS = [
  ["email", (c) => /email/i.test(c)],
  ["token", (c) => /token/i.test(c)],
  ["name", (c) => /\bname\b/i.test(c.replace(/\b(?:e|err|error)\.name\b/g, ""))],
  ["ip/addr", (c) => /\b(?:ip|addr)\b/i.test(c.replace(/\bmaskIp\s*\([^)]*\)/g, ""))],
];

const leaksIn = (code) => LEAKS.filter(([, hit]) => hit(code)).map(([what]) => what);

test("the scanner sees a leak and lets a masked address through", () => {
  const calls = (s) => logCalls(s).map((c) => leaksIn(c.code));
  assert.deepEqual(calls('log("x " + user.email)'), [["email"]]);
  assert.deepEqual(calls("console.warn(`t=${token}`)"), [["token"]]);
  assert.deepEqual(calls('this.log("hi " + name)'), [["name"]]);
  assert.deepEqual(calls('log("from " + ip)'), [["ip/addr"]]);
  assert.deepEqual(calls('log("from " + maskIp(ip))'), [[]]);
  assert.deepEqual(calls('log("failed (" + (e.code || e.name) + ")")'), [[]]);
  assert.deepEqual(calls('log("the email and token words in a message are fine")'), [[]]);
  assert.deepEqual(calls("catalog(email)"), [], "not a log call");
});

test("the players, geo and admin-login modules log no e-mail, token, name or full address", () => {
  const found = [];
  for (const f of FILES) {
    const src = fs.readFileSync(path.join(ROOT, f), "utf8");
    for (const c of logCalls(src)) {
      const what = leaksIn(c.code);
      if (what.length) found.push(`${f}:${c.line} ${what.join(",")}`);
    }
  }
  assert.ok(FILES.length > 10, "the scan found the modules");
  assert.deepEqual(found, []);
});

test("no tracked file holds a webmail address", () => {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: ROOT, encoding: "utf8", maxBuffer: 64 << 20 })
    .split("\0").filter(Boolean);
  const ADDRESS = /[A-Za-z0-9._%+-]+@(?:gmail|googlemail)\.com/i;
  const hits = files.filter((f) => {
    const p = path.join(ROOT, f);
    try { return fs.statSync(p).isFile() && fs.statSync(p).size < (8 << 20) && ADDRESS.test(fs.readFileSync(p, "utf8")); }
    catch { return false; }
  });
  assert.deepEqual(hits, []);
});
