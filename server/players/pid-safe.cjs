// pid-safe.cjs — may a pid name a stored doc? docSafe(pid): letters, digits,
// "_" and "-", 1 to 128 long (no "/" for Firestore, no "~" for visit ids).
// pidGate({log}) -> (pid) -> boolean: the same check, and the first refused
// pid is logged once, masked; the caller keeps such a player in memory only.
/* players-admin Task 4. */
"use strict";

const SAFE = /^[A-Za-z0-9_-]{1,128}$/;
const docSafe = (pid) => typeof pid === "string" && SAFE.test(pid);
const maskPid = (pid) => String(pid).slice(0, 2) + "…";

function pidGate({ log }) {
  let told = false;
  return (pid) => {
    if (docSafe(pid)) return true;
    if (!told) log("players: a pid not fit for a doc id (" + maskPid(pid) + ") is kept in memory only");
    told = true;
    return false;
  };
}

module.exports = { docSafe, pidGate };
