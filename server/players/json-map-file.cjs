// json-map-file.cjs — jsonMapFile({path, fs}): one JSON object {key: value}
// in a file, read once and replaced whole on each change (temp + rename).
//   read()     -> a copy of the object ({} when the file does not exist yet);
//   update(fn) -> fn(object) changes it, then the file is rewritten.
// Updates run one at a time. A file that is not JSON rejects (left untouched).
/* players-admin Task 4 (the file adapters of directory-record and ban-record). */
"use strict";

function jsonMapFile({ path, fs }) {
  let kept = null;
  let chain = Promise.resolve();
  const load = async () => {
    if (kept) return kept;
    let text;
    try { text = await fs.promises.readFile(path, "utf8"); }
    catch (e) { if (e.code === "ENOENT") return (kept = {}); throw e; }
    return (kept = JSON.parse(text));
  };
  const save = async (obj) => {
    const tmp = path + ".tmp";
    await fs.promises.writeFile(tmp, JSON.stringify(obj));
    await fs.promises.rename(tmp, path);
  };
  const run = (job) => {
    const p = chain.then(job);
    chain = p.catch(() => {});
    return p;
  };
  return {
    read: () => run(async () => structuredClone(await load())),
    update: (fn) => run(async () => { const obj = await load(); fn(obj); await save(obj); }),
  };
}

module.exports = { jsonMapFile };
