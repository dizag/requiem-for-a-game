// secrets.cjs — secretOf: a secret setting, from NAME or from the file
// NAME_FILE (a Docker secret). Never logs the value.
"use strict";

// env[name], else the trimmed contents of the file env[name + "_FILE"], else null
function secretOf(env, name, fs) {
  if (env[name]) return String(env[name]);
  const file = env[name + "_FILE"];
  if (file) return String(fs.readFileSync(file, "utf8")).trim();
  return null;
}

/* final fix wave: the id-ticket key. Neither PAC_ID_KEY nor PAC_ID_KEY_FILE
   set: null (a random key per start; guest ids reset). Set but empty (or a
   blank file) in Firebase mode: an error, because the accounts' guest ids
   would silently change on every restart. Without Firebase an empty one is
   null as before. The error never names the value. */
function idKeyOf(env, fs, firebase) {
  const set = env.PAC_ID_KEY != null || env.PAC_ID_KEY_FILE != null;
  const key = secretOf(env, "PAC_ID_KEY", fs) || null;
  if (set && !key && firebase) {
    throw new Error("PAC_ID_KEY / PAC_ID_KEY_FILE is set but empty: refusing to start in Firebase mode");
  }
  return key;
}

module.exports = { secretOf, idKeyOf };
