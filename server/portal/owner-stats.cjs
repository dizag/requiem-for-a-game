// owner-stats.cjs — economy Task 13: whom a portal faces. ownerStatsOf
// ({profiles, records}) -> owner -> {def, held}: def = the owner's
// attacks defended (its profile's stats.defended; 0 for a guest, who has
// no profile), held = how many maze records the owner holds. Read on a
// {t:"beyond"} ask only (low-frequency, never on the tick path).
"use strict";

function ownerStatsOf({ profiles, records }) {
  const defOf = (owner) => profiles.view(owner)?.stats.defended ?? 0;
  const heldOf = (owner) => Array.from(records.values()).filter((rec) => rec.cid === owner).length;
  return (owner) => ({ def: defOf(owner), held: heldOf(owner) });
}

module.exports = { ownerStatsOf };
