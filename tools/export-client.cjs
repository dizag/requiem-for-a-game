// tools/export-client.cjs — what the export tools (export-db.cjs,
// export-visits.cjs) share: the exit codes, the admin password's sources, the
// Basic auth header and one GET /export page.
//   passwordOf(env, fs, who)  PAC_ADMIN_PASS, else ~/.pacman-admin-pass, else
//                             the file named by PAC_ADMIN_PASS_FILE; never an
//                             argument, never in a URL, never printed
//   basicAuth(pass)           the Authorization header value
//   getPage(fetchFn, base, auth, params, who) -> {items, next}: GET /export
//                             with the params (section, limit, after, since)
/* players-admin Task 7: moved out of export-db.cjs as is (export-visits
   needs the same), the messages named by `who`. */
"use strict";
const path = require("node:path");

const EXIT = Object.freeze({ OK: 0, FAIL: 1, NO_PASS: 2, HTTP: 3 });

class ExitError extends Error {
  constructor(code, message) { super(message); this.code = code; }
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
function passwordOf(env, fs, who) {
  for (const source of PASS_SOURCES) {
    const pass = source(env, fs);
    if (pass) return pass;
  }
  throw new ExitError(EXIT.NO_PASS, who + ": no admin password (PAC_ADMIN_PASS, ~/.pacman-admin-pass "
                                    + "or PAC_ADMIN_PASS_FILE)");
}

const basicAuth = (pass) => "Basic " + Buffer.from("admin:" + pass, "utf8").toString("base64");

// ---- one page: GET /export; a refused, unreachable or malformed one is EXIT.HTTP
const isPage = (p) => p !== null && typeof p === "object" && Array.isArray(p.items)
  && (p.next === null || typeof p.next === "string");

async function getPage(fetchFn, base, auth, params, who) {
  const u = new URL("/export", base);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) u.searchParams.set(k, String(v));
  let res;
  try {
    res = await fetchFn(u, { headers: { authorization: auth } });
  } catch (e) {
    throw new ExitError(EXIT.HTTP, who + ": cannot reach the relay (" + (e.cause ? e.cause.code : e.name) + ")");
  }
  if (res.status !== 200) throw new ExitError(EXIT.HTTP, who + ": " + params.section + ": HTTP " + res.status);
  const page = await res.json().catch(() => null);
  if (!isPage(page)) throw new ExitError(EXIT.HTTP, who + ": " + params.section + ": not an export page");
  return page;
}

module.exports = { EXIT, ExitError, passwordOf, basicAuth, getPage };
