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

module.exports = { secretOf };
