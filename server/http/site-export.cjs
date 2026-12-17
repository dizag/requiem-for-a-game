"use strict";
// server/http/site-export.cjs — the production site (deploy/compose.prod.yml, "site"). nginx serves
// the files itself, so the stamping the relay does per request in dev (stamps.cjs) is done once here,
// on a copy of the page files: every stamped name becomes a hard link to its file, every page gets its
// import map, and the sha256 of each inline <script> goes to nginx's CSP (the import map changes with
// every content change, so a hash fixed in the config can never match).
const path = require("path");
const crypto = require("crypto");
const { SiteStamps, stampPage } = require("./stamps.cjs");

const INLINE = /<script\b(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g;

/** the CSP source of each inline script of a page: 'sha256-<base64>' */
function inlineHashes(html) {
  return [...html.matchAll(INLINE)].map((m) => "'sha256-" + crypto.createHash("sha256").update(m[1], "utf8").digest("base64") + "'");
}

/** root: the copied site; pages: its .html files (relative); cfg: STATIC_STAMP; mapEntries: what the
 *  pages' import maps name for each [plain, stamped] (asset-origin.cjs: some at another host). Returns the CSP sources. */
function exportSite({ fs, root, pages, cfg, mapEntries = (e) => e }) {
  const stamps = new SiteStamps({ fs, root, cfg });
  for (const [plain, stamped] of stamps.entries()) {
    const to = path.join(root, stamped);
    if (!fs.existsSync(to)) fs.linkSync(path.join(root, plain), to);
  }
  const sources = new Set(), named = new Map(mapEntries(stamps.entries()));
  for (const page of pages) {
    const file = path.join(root, page);
    if (!fs.existsSync(file)) continue;
    const html = stampPage(fs.readFileSync(file, "utf8"), named);
    fs.writeFileSync(file, html);
    for (const s of inlineHashes(html)) sources.add(s);
  }
  return { stamped: stamps.size, sources: [...sources] };
}

/** the nginx include: the variable the CSP header in site.conf.template reads */
const cspConf = (sources) => 'set $csp_inline "' + sources.join(" ") + '";\n';

module.exports = { exportSite, inlineHashes, cspConf };
