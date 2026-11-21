// record-upgrade.cjs — upgradeRecord: a conquered maze's record written
// before the economy plan takes today's standard rules and plugin ids.
/* Economy plan, Task 16 (controller ruling on concern 1). A record keeps
   the rules hex and plugin ids of the room it was won in. A record won
   before the plan has the standard set of that time (no "mission") and a
   rules hex of the old set and the old DEFAULTS: its sleeping room would
   refuse every attacker on today's page (refused.rules), and a snap the
   owner plays today (with a mission layer) would not restore in the old
   set after a relay restart. loadWorld upgrades such a record once, at
   load: plugins = today's standard ids, rules = today's standard hex (the
   relay's readPlugins). Its snap is left as it was: upgradeSnap brings it
   up where it is read.
   Which records count: only a record whose plugin ids are exactly the
   pre-plan standard list (PRE_ECONOMY_IDS: STD_PLUGINS at 3712bb5, the
   plan's start, the same ids in the same order). A custom or classic set,
   a record with no rules, or one already on today's set comes back as the
   same object. Pure and deterministic: the input is not changed. */
"use strict";

const PRE_ECONOMY_IDS = Object.freeze([
  "core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route",
  "ghost-hunt", "ghost-orders", "ghost-ambush", "bombs", "portals",
]);

const sameIds = (a, b) => Array.isArray(a) && Array.isArray(b) &&
  a.length === b.length && a.every((id, i) => id === b[i]);

// std: { stdIds, stdRulesHex } (readPlugins)
function upgradeRecord(rec, std) {
  if (!rec || !rec.rules || !std || !sameIds(rec.plugins, PRE_ECONOMY_IDS)) return rec;
  if (sameIds(std.stdIds, PRE_ECONOMY_IDS)) return rec;
  return { ...rec, plugins: std.stdIds.slice(), rules: std.stdRulesHex };
}

module.exports = { upgradeRecord, PRE_ECONOMY_IDS };
