// archive-ring.cjs — ArchiveRing: the closed rooms kept for the review AFTER
// (B4). Two caps: the number of rooms and their total size in bytes (JSON
// length). Exact accounting: an entry adds its bytes, an evicted one takes
// them back. Over a cap the oldest goes first; over the byte cap alone the
// newest always stays.
"use strict";

class ArchiveRing {
  constructor({ maxRooms, maxBytes }) {
    this.maxRooms = maxRooms;
    this.maxBytes = maxBytes;
    this._ring = [];
    this._bytes = 0;
  }

  push(entry) {
    const n = JSON.stringify(entry).length;
    this._ring.push(entry); this._bytes += n;
    while (this._ring.length > this.maxRooms ||
           (this._bytes > this.maxBytes && this._ring.length > 1)) {
      this._bytes -= JSON.stringify(this._ring.shift()).length;
    }
  }

  list() { return this._ring.slice(); }
  bytes() { return this._bytes; }
}

module.exports = { ArchiveRing };
