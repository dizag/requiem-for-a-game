"use strict";
// server/http/static-file.cjs — sends one file of the site. The browser keeps it and asks again on
// each load (ETag from size + time: 304, nothing sent, when it has it); kinds that pack well go
// gzipped when the browser takes it (STATIC_GZIP). Owner 2026-12-12: on a phone the game hung while
// loading — every visit downloaded all ~300 files and the 20 MB models again, unpacked ("no-store").
const path = require("path");
const zlib = require("zlib");
const { STATIC_GZIP } = require("../config/relay-limits.cjs");

const PACKS = new Set(STATIC_GZIP.exts);
const tagOf = (st) => '"' + st.size.toString(36) + "-" + Math.floor(st.mtimeMs).toString(36) + '"';

/** file: an existing file's full path; type: its Content-Type */
function sendFile(req, res, { fs, file, type }) {
  const st = fs.statSync(file), etag = tagOf(st);
  const head = { "Content-Type": type, "Cache-Control": "no-cache", ETag: etag, Vary: "Accept-Encoding" };
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, head); res.end(); return; }
  const gzip = PACKS.has(path.extname(file)) && /\bgzip\b/.test(String(req.headers["accept-encoding"] || ""));
  if (!gzip) { res.writeHead(200, { ...head, "Content-Length": st.size }); fs.createReadStream(file).pipe(res); return; }
  res.writeHead(200, { ...head, "Content-Encoding": "gzip" });
  fs.createReadStream(file).pipe(zlib.createGzip({ level: STATIC_GZIP.level })).pipe(res);
}

module.exports = { sendFile };
