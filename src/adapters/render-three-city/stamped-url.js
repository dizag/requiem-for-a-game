// render-three-city/stamped-url.js — owner 2026-12-12: a model's url under its stamped name
// (server/http/stamps.cjs: the page's import map lists every file as name.<hash>.ext, so the
// browser keeps it and a changed model is a new name). The map is the page's; import.meta.resolve
// reads it. No map, no entry, or an older browser: the url as it is.
//   base: the page's address (location.href); resolve: import.meta.resolve (a test gives its own)
export function stampedUrl(url, base, resolve) {
  if (!base || typeof resolve !== "function") return url;
  try {
    const full = new URL(url, base).href, got = resolve(full);
    return got === full ? url : got;
  } catch (e) { return url; }
}

/** the page's own: its address and import map */
export const pageStamp = (url) => stampedUrl(url, globalThis.location && globalThis.location.href,
  import.meta.resolve ? (u) => import.meta.resolve(u) : null);
