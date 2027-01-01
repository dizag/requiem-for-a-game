"use strict";
// server/http/stamps.cjs — owner 2026-12-12: "different checksums in the file names, to get past
// the cache". Every file the page loads goes out under a name with a fingerprint of its content
// (src/app/main.js -> /src/app/main.3f9c2a17d0.js): the browser keeps it a year and never asks
// again, and a changed file is a new name, so an old copy is never drawn from the cache. The pages
// (.html) are asked anew each time and carry the list as their import map: the modules (a relative
// import resolves through it too) and the 3D models (the page's import.meta.resolve).
// A name stamped by an earlier start (a page left open over a restart) gets today's file, asked anew.
const path = require("path");
const crypto = require("crypto");

const MAP_TAG = /<script type="importmap">([\s\S]*?)<\/script>/;
const SRC_ATTR = /(<(?:script|img)\b[^>]*\bsrc=")([^"]+)(")/g;
const keyOf = (u) => "/" + u.replace(/^\.?\//, "");

/** html with the list put in: merged into its import map, its own <script src> and <img src> stamped */
function stampPage(html, to) {
  const list = Object.fromEntries(to);
  const map = MAP_TAG.exec(html);
  const merged = map ? JSON.parse(map[1]) : {};
  merged.imports = { ...list, ...(merged.imports || {}) };
  const tag = '<script type="importmap">' + JSON.stringify(merged) + "</script>";
  const withMap = map ? html.replace(MAP_TAG, () => tag) : html.replace(/<head>/i, (h) => h + "\n" + tag);
  return withMap.replace(SRC_ATTR, (m, a, u, z) => (to.has(keyOf(u)) ? a + to.get(keyOf(u)) + z : m));
}

class SiteStamps {
  #fs; #root; #exts; #to = new Map(); #from = new Map(); #pages = new Map(); #old;

  /** cfg: STATIC_STAMP {dirs, exts, len} */
  constructor({ fs, root, cfg }) {
    this.#fs = fs; this.#root = root; this.#exts = new Set(cfg.exts);
    this.#old = new RegExp("^(.+)\\.[0-9a-f]{" + cfg.len + "}(\\.[A-Za-z0-9]+)$");
    for (const d of cfg.dirs) this.#walk(d, cfg.len);
  }

  #walk(rel, len) {
    const abs = path.join(this.#root, rel);
    if (!this.#fs.existsSync(abs)) return;
    for (const e of this.#fs.readdirSync(abs, { withFileTypes: true })) {
      const r = rel + "/" + e.name;
      if (e.isDirectory()) this.#walk(r, len);
      // an already stamped name (an exported site's hard link, site-export.cjs) is not stamped again
      else if (this.#exts.has(path.extname(e.name)) && !this.#old.test(e.name)) this.#stamp(r, len);
    }
  }

  #stamp(rel, len) {
    const abs = path.join(this.#root, rel);
    const hash = crypto.createHash("sha256").update(this.#fs.readFileSync(abs)).digest("hex").slice(0, len);
    const url = keyOf(rel), ext = path.extname(url);
    const stamped = url.slice(0, -ext.length) + "." + hash + ext;
    this.#to.set(url, stamped); this.#from.set(stamped, abs);
  }

  get size() { return this.#to.size; }
  /** every [plain url, stamped url] of this start (the prod site export links them) */
  entries() { return [...this.#to]; }
  /** /src/x.js -> /src/x.<hash>.js, or null */
  stampedOf(p) { return this.#to.get(p) || null; }
  /** the file behind a stamp of this start, or null */
  fileOf(p) { return this.#from.get(p) || null; }
  /** a stamp of an earlier start -> its plain path, or null */
  plainOf(p) { const m = this.#old.exec(p); return m ? m[1] + m[2] : null; }
  /** a page's html with the list put in (made once per page) */
  page(file) {
    if (!this.#pages.has(file)) this.#pages.set(file, stampPage(this.#fs.readFileSync(file, "utf8"), this.#to));
    return this.#pages.get(file);
  }
}

module.exports = { SiteStamps, stampPage };
