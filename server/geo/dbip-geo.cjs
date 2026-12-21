// dbip-geo.cjs — the GeoPort over the DB-IP City Lite .mmdb file (offline).
// final fix wave I2: the file is read asynchronously (fs.promises) at start()
// and then every recheckMs (a timer on the injected clock); a new mtime opens
// a new Reader, which takes over only once it is built. lookup() never
// touches the disk: before the first load it answers null (the "?" place).
// A missing or bad file keeps the reader already loaded (or null) and gives
// ONE log line that carries no address. Fs, clock and Reader are injected
// (mmdb-lib's Reader). stop() clears the timer.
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
  let reader = null, loadedMtime = null, complained = false, timer = null, on = false;

  const complain = (why) => {
    if (complained) return;
    complained = true;
    log(`geo: no usable database (${why})`);
  };

  // read the file when its mtime is new, then swap the reader; never rejects
  async function reload() {
    try {
      const { mtimeMs } = await fs.promises.stat(path);
      if (reader && mtimeMs === loadedMtime) return;
      const next = new Reader(await fs.promises.readFile(path));
      reader = next; loadedMtime = mtimeMs; complained = false;
    } catch (e) {
      complain(e && e.code === "ENOENT" ? "file missing" : "file unreadable");
    }
  }

  function schedule() {
    if (!on) return;
    timer = clock.setTimeout(() => { timer = null; return reload().then(schedule); }, recheckMs);
    if (timer && timer.unref) timer.unref();
  }

  // the first load; the promise settles when it is done (it never rejects)
  function start() {
    if (on) return Promise.resolve();
    on = true;
    return reload().then(schedule);
  }

  function stop() {
    on = false;
    if (timer) clock.clearTimeout(timer);
    timer = null;
  }

  function lookup(ip) {
    if (!reader) return null;
    try { return placeOf(reader.get(stripV4Mapped(ip))); } catch { return null; }
  }
  return { lookup, start, stop };
}

module.exports = { DbipGeo };
