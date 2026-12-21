// visit-keys.cjs — the names of a stored visit:
//   visitId(v)   = pid + "~" + (START_MAX - start) in base 36 (9 wide) + "~"
//                  + tabTag(v.tab): the start is inverted, so one pid's ids in
//                  ascending order are newest first (an ascending id scan needs
//                  no Firestore index; a descending one does);
//   tabTag(tab)  = the first 6 [A-Za-z0-9] characters of the tab token;
//   storedVisit(v) = the visit's stored fields only (the tab token itself is
//                  not kept, only its tag in the id);
//   sinceCursor(end, id) = "<end>|<id>", the composite cursor of since();
//   parseCursor(c) -> {end, id} | null: null for no cursor and for a broken
//                  one (no "|", an end that is not a finite number), so a
//                  bad cursor reads as "from the start", never a NaN position.
/* players-admin Task 4 (rulings F5, F7). */
"use strict";

const START_WIDTH = 9;
const START_MAX = 36 ** START_WIDTH - 1;
const TAG_LEN = 6;
const FIELDS = Object.freeze(["pid", "kind", "nick", "ip", "country", "city", "start", "end", "ms"]);

const tabTag = (tab) => (String(tab ?? "").match(/[A-Za-z0-9]/g) || []).slice(0, TAG_LEN).join("");
const visitId = (v) => v.pid + "~" + (START_MAX - v.start).toString(36).padStart(START_WIDTH, "0") + "~" + tabTag(v.tab);
const storedVisit = (v) => Object.fromEntries(FIELDS.map((k) => [k, v[k]]));

const sinceCursor = (end, id) => end + "|" + id;
function parseCursor(c) {
  const text = String(c ?? "");
  const at = text.indexOf("|");
  const end = at > 0 ? Number(text.slice(0, at)) : NaN;
  return Number.isFinite(end) ? { end, id: text.slice(at + 1) } : null;
}

module.exports = { START_MAX, visitId, tabTag, storedVisit, sinceCursor, parseCursor };
