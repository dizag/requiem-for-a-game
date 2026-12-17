"use strict";
// server/http/asset-origin.cjs — owner 2026-12-18: the heavy files (the 3D city, media/city, ~54 MB)
// come from a static host (GitHub Pages, .github/workflows/assets-pages.yml), not from the game
// server, so a small server only sends the page and the game. The page's import map (stamps.cjs)
// then names those files at that host: <base>/<path>?v=<the same content hash>, so a changed model
// is still a new address. No base: the entries as they are (same server, as before).
const STAMP = /\.([0-9a-f]+)(\.[A-Za-z0-9]+)$/;

/** base: "https://host/path" or "" ; dirs: the site dirs that live there ("media/city") */
function remoteAssets(entries, { base, dirs }) {
  if (!base) return entries;
  const root = base.replace(/\/+$/, "");
  const under = dirs.map((d) => "/" + d.replace(/^\/+|\/+$/g, "") + "/");
  return entries.map(([plain, stamped]) => {
    if (!under.some((d) => plain.startsWith(d))) return [plain, stamped];
    const m = STAMP.exec(stamped);
    return [plain, root + plain + (m ? "?v=" + m[1] : "")];
  });
}

/** the CSP source for that host (scheme + host), or "" */
function assetSource(base) {
  if (!base) return "";
  const u = new URL(base);
  if (u.protocol !== "https:") throw new Error("asset base must be https: " + base);
  return u.origin;
}

/** the nginx include line: the variable the CSP header in site.conf.template reads */
const assetsConf = (base) => 'set $csp_assets "' + assetSource(base) + '";\n';

module.exports = { remoteAssets, assetSource, assetsConf };
