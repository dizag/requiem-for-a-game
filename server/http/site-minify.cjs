"use strict";
// server/http/site-minify.cjs — the production site (deploy/compose.prod.yml, "site"): the code is sent
// without comments and spaces. Runs on the copy of the page files, before site-export.cjs stamps them, so
// each stamp is the hash of what the browser gets. nginx still gzips the result (site.conf.template).
// transform(code, file) -> code is the minifier (tools/export-site.cjs: esbuild), given from outside.
const path = require("path");

/** every file under root/dirs with one of exts, rewritten by transform; returns { files, before, after } */
function minifyTree({ fs, root, dirs, exts, transform }) {
  const out = { files: 0, before: 0, after: 0 };
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) { walk(file); continue; }
      if (!e.isFile() || !exts.includes(path.extname(e.name))) continue;
      const code = fs.readFileSync(file, "utf8"), min = transform(code, path.relative(root, file));
      fs.writeFileSync(file, min);
      out.files++; out.before += Buffer.byteLength(code); out.after += Buffer.byteLength(min);
    }
  };
  for (const d of dirs) { const dir = path.join(root, d); if (fs.existsSync(dir)) walk(dir); }
  return out;
}

module.exports = { minifyTree };
