#!/usr/bin/env node
// tools/export-site.cjs — the "site" service of deploy/compose.prod.yml runs this on the copied page
// files: stamped names (hard links), each page's import map, and the CSP include for nginx.
//
//   node tools/export-site.cjs <site root> <csp include file>
const fs = require("fs");
const path = require("path");
const { exportSite, cspConf } = require("../server/http/site-export.cjs");
const { STATIC_STAMP } = require("../server/config/relay-limits.cjs");

const PAGES = ["index.html", "admin.html", "clans.html"];
const [root, conf] = process.argv.slice(2);
if (!root || !conf) { console.error("usage: export-site.cjs <site root> <csp include file>"); process.exit(2); }

const out = exportSite({ fs, root: path.resolve(root), pages: PAGES, cfg: STATIC_STAMP });
fs.writeFileSync(conf, cspConf(out.sources));
console.log("site: " + out.stamped + " files stamped, " + out.sources.length + " inline script hash(es)");
