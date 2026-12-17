#!/usr/bin/env node
// tools/export-site.cjs — the "site" service of deploy/compose.prod.yml runs this on the copied page
// files: the code minified (esbuild, server/http/site-minify.cjs), stamped names (hard links), each
// page's import map, and the CSP include for nginx.
// PAC_ASSET_BASE (optional, https): the heavy dirs (ASSET_DIRS) are named at that host instead
// (server/http/asset-origin.cjs; GitHub Pages, .github/workflows/assets-pages.yml).
//
//   node tools/export-site.cjs <site root> <csp include file>
const fs = require("fs");
const path = require("path");
const { exportSite, cspConf } = require("../server/http/site-export.cjs");
const { remoteAssets, assetsConf } = require("../server/http/asset-origin.cjs");
const { minifyTree } = require("../server/http/site-minify.cjs");
const { STATIC_STAMP } = require("../server/config/relay-limits.cjs");
const esbuild = require("esbuild");

const PAGES = ["index.html", "admin.html", "clans.html"];
const ASSET_DIRS = ["media/city"];
const CODE_DIRS = ["src"];
// no format: a file stays as it is (module or not), only its own names shrink; utf8 keeps the Bulgarian text short
const minifyJs = (code, file) => esbuild.transformSync(code, { loader: "js", minify: true, charset: "utf8", legalComments: "none", sourcefile: file }).code;
const [root, conf] = process.argv.slice(2);
if (!root || !conf) { console.error("usage: export-site.cjs <site root> <csp include file>"); process.exit(2); }

const min = minifyTree({ fs, root: path.resolve(root), dirs: CODE_DIRS, exts: [".js"], transform: minifyJs });
const base = process.env.PAC_ASSET_BASE || "";
const mapEntries = (entries) => remoteAssets(entries, { base, dirs: ASSET_DIRS });
const out = exportSite({ fs, root: path.resolve(root), pages: PAGES, cfg: STATIC_STAMP, mapEntries });
fs.writeFileSync(conf, cspConf(out.sources) + assetsConf(base));
console.log("site: " + min.files + " js minified " + Math.round(min.before / 1024) + " -> " + Math.round(min.after / 1024) + " KB");
console.log("site: " + out.stamped + " files stamped, " + out.sources.length + " inline script hash(es)" +
  (base ? ", " + ASSET_DIRS.join(" ") + " at " + base : ""));
