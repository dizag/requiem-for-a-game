// src/app/snap-banner.js — the banner "the snapshot did not fit — the maze is
// clean". It belongs to the session that hit the mismatch, never to the maze:
// a snap sent under it must not carry it, and a maze that comes in (the
// welcome's snap or a catch-up bundle) must not bring an old one back (owner
// 2026-12-18, 2026-12-20). msg is outside the wire hash, so clearing is safe.
const MISMATCH = "owned.snapMismatch";   // the banner key (src/lang)

export function showMismatch(w){ w.msg = MISMATCH; w.msgArgs = null; }

/** s: a world, or a snap's data (both hold msg / msgArgs); returns s */
export function dropMismatch(s){
  if (s.msg === MISMATCH){ s.msg = ""; s.msgArgs = null; }
  return s;
}
