// dbip-geo.cjs — the GeoPort over the DB-IP City Lite .mmdb file (offline).
// The first lookup reads the file; later the mtime is re-checked at most every
// recheckMs and the file is reopened when it changed (the monthly update renames
// a new file over it). A missing or bad file gives null (or keeps the reader
// already loaded) and ONE log line that carries no address. Fs, clock and Reader are injected (mmdb-lib's Reader).
"use strict";
const { checkPlace } = require("./geo-port.cjs");

const stripV4Mapped = (ip) => String(ip || "").replace(/^::ffff:/i, "");

// mmdb record -> the port's place (null when it has no country)
function placeOf(rec) {
  if (!rec) return null;
  return checkPlace({
    country: rec.country && rec.country.iso_code,
    city: (rec.city && rec.city.names && rec.city.names.en) || "",
  });
}

function DbipGeo({ path, fs, clock, Reader, recheckMs, log = console.log }) {
  let reader = null, loadedMtime = null, nextCheck = -Infinity, complained = false;

  const complain = (why) => {
    if (complained) return;
    complained = true;
    log(`geo: no usable database (${why})`);
  };

  // open the file when its mtime is new; keep the old reader if it is the same
  function refresh() {
    const now = clock.now();
    if (now < nextCheck) return;
    nextCheck = now + recheckMs;
    try {
      const mtime = fs.statSync(path).mtimeMs;
      if (reader && mtime === loadedMtime) return;
      reader = new Reader(fs.readFileSync(path));
      loadedMtime = mtime;
      complained = false;
    } catch (e) {
      // a reader already loaded stays in use; only a never-loaded one means null
      complain(e && e.code === "ENOENT" ? "file missing" : "file unreadable");
    }
  }

  function lookup(ip) {
    refresh();
    if (!reader) return null;
    try { return placeOf(reader.get(stripV4Mapped(ip))); } catch { return null; }
  }
  return { lookup };
}

module.exports = { DbipGeo };
