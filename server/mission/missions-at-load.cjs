// missions-at-load.cjs — loseHomeless: economy final review M1. After a
// relay restart only the owned mazes' rooms are rebuilt (sleeping); a
// floor or drop mission of any other room lies in a room that is gone, and
// roomWiped (live rooms only) never reaches it. At the load each such
// mission turns "lost": MissionCarry.placeLost places it again on the
// code's next join, the normal path.
"use strict";

const HOMELESS = new Set(["floor", "drop"]);
const LOST = { where: "lost", cell: null, cid: null, seat: null, handUntil: null };

// book: MissionBook (loaded); registry: has(code)
function loseHomeless(book, registry) {
  for (const m of book.find((o) => HOMELESS.has(o.where) && !registry.has(o.code)))
    book.set(m.id, LOST);
}

module.exports = { loseHomeless };
