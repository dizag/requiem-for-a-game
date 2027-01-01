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
   same object. Pure and deterministic: the input is not changed.
   Artifacts plan Task 10 (spec §6.11): the plugin "bombs" became
   "artifacts". A record of the economy's standard set (ECONOMY_IDS: the
   standard list with "bombs") takes today's standard ids and hex too; any
   other set naming "bombs" gets "artifacts" in its place and the rules hex
   of the renamed set (std.rulesOf). Its snap is upgraded where it is read
   (snap-upgrade.cjs). upgradeKit: a stored kit of before the artifacts
   {bombs: n, rescue} is {pack: [{type:"bombs", count: n}] (none at 0),
   hp: HERO_HP, rescue}; a current kit comes back as the same object.
   Numbers fix (2026-12-06): the rules hex also covers the game's numbers
   (config.json). A record keeps the hex of the day it was won, so after a
   number changed (hero / ghost speed) its sleeping room refused every
   attacker on today's page (refused.rules) for good. A record whose hex is
   not the one its own plugin ids give today (std.rulesOf) takes that hex,
   whatever its set. Safe: this runs at load only, when no seat plays in
   any room, so one running world never has two rule sets; a snap holds
   state, not numbers, and restores to the same wireHash under any numbers.
   A maze's own numbers (worldOpts.numbers in rec.baseOpts) are not touched:
   they travel with the room, outside the rules hex.
   Maze tempo (2026-12-06): the plugin "tempo" came last in the standard
   list. A record of the standard set of before it (PRE_TEMPO_IDS) takes
   today's standard ids and hex, as the older standard sets do: its portal
   lets attackers in (no refused.rules) and the maze has a tempo. Its snap
   gets the tempo layer where it is read (snap-upgrade.cjs).
   POSITION (owner 2026-12-08): the plugin "ghost-position" came right after
   "ghost-ambush". A record of the standard set of before it
   (PRE_POSITION_IDS) takes today's standard ids and hex the same way; its
   snap's old square patrols are set free where it is read.
   The ghosts keep apart (owner 2026-12-08): the plugin "ghost-spread" came
   right after "ghost-position". A record of the standard set of before it
   (PRE_SPREAD_IDS) takes today's standard ids and hex the same way; the
   plugin has no state of its own, so a snap needs nothing.
   Portals (owner 2027-01-01): the plugin "gates" came last. A record of the
   standard set of before it (PRE_GATES_IDS) takes today's standard ids and
   hex the same way; its snap gets the gates layer where it is read. */
"use strict";

const { DEFAULTS } = require("../../src/config/numbers.js");

const PRE_ECONOMY_IDS = Object.freeze([
  "core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route",
  "ghost-hunt", "ghost-orders", "ghost-ambush", "bombs", "portals",
]);

const OLD_ID = "bombs", NEW_ID = "artifacts";
const ECONOMY_IDS = Object.freeze([...PRE_ECONOMY_IDS, "mission"]);

// the standard list right before the tempo plugin (STD_PLUGINS at 1642904)
const PRE_TEMPO_IDS = Object.freeze([
  "core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route",
  "ghost-hunt", "ghost-orders", "ghost-ambush", "artifacts", "portals",
  "mission", "spawn-shield",
]);
// the standard list right before ghost-position (owner 2026-12-08)
const PRE_POSITION_IDS = Object.freeze([
  "core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route",
  "ghost-hunt", "ghost-orders", "ghost-ambush", "artifacts", "portals",
  "mission", "spawn-shield", "tempo",
]);
// the standard list right before ghost-spread (owner 2026-12-08)
const PRE_SPREAD_IDS = Object.freeze([
  "core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route",
  "ghost-hunt", "ghost-orders", "ghost-ambush", "ghost-position", "artifacts",
  "portals", "mission", "spawn-shield", "tempo",
]);
// the standard list right before gates (owner 2027-01-01)
const PRE_GATES_IDS = Object.freeze([
  "core-cmds", "towers", "siege", "ghost-mods", "ghost-patrol", "ghost-route",
  "ghost-hunt", "ghost-orders", "ghost-ambush", "ghost-position", "ghost-spread",
  "artifacts", "portals", "mission", "spawn-shield", "tempo",
]);
const OLD_STD = Object.freeze([PRE_ECONOMY_IDS, ECONOMY_IDS, PRE_TEMPO_IDS, PRE_POSITION_IDS,
                               PRE_SPREAD_IDS, PRE_GATES_IDS]);

const sameIds = (a, b) => Array.isArray(a) && Array.isArray(b) &&
  a.length === b.length && a.every((id, i) => id === b[i]);

const isStdOld = (ids) => OLD_STD.some((old) => sameIds(ids, old));
const renamed = (ids) => ids.map((id) => (id === OLD_ID ? NEW_ID : id));

// the hex the record's own ids give today; the record's hex when the ids
// are not a list or the relay does not know one (the load logs it)
function todayRules(rec, std) {
  if (!Array.isArray(rec.plugins) || typeof std.rulesOf !== "function") return rec.rules;
  try { return std.rulesOf(rec.plugins); } catch { return rec.rules; }
}

// the record's case: an old standard set, another set naming "bombs", or none
const CASES = [
  [(rec, std) => isStdOld(rec.plugins) && !sameIds(std.stdIds, rec.plugins),
   (rec, std) => ({ ...rec, plugins: std.stdIds.slice(), rules: std.stdRulesHex })],
  [(rec, std) => Array.isArray(rec.plugins) && rec.plugins.includes(OLD_ID) && typeof std.rulesOf === "function",
   (rec, std) => {
     const plugins = renamed(rec.plugins);
     // an id the relay does not know: as it is (the load logs it)
     try { return { ...rec, plugins, rules: std.rulesOf(plugins) }; } catch { return rec; }
   }],
  // today's ids, the hex of other numbers (or tables): today's hex of its set
  [(rec, std) => rec.rules !== todayRules(rec, std),
   (rec, std) => ({ ...rec, rules: todayRules(rec, std) })],
];

// std: { stdIds, stdRulesHex, rulesOf } (readPlugins)
function upgradeRecord(rec, std) {
  if (!rec || !rec.rules || !std) return rec;
  const hit = CASES.find(([holds]) => holds(rec, std));
  return hit ? hit[1](rec, std) : rec;
}

const isCount = (n) => Number.isSafeInteger(n) && n >= 0;
const isOldKit = (kit) => kit !== null && typeof kit === "object" && isCount(kit.bombs) && !("pack" in kit);
// by "the kit is of before the artifacts"
const KIT = {
  true:  (kit) => ({ pack: kit.bombs > 0 ? [{ type: OLD_ID, count: kit.bombs }] : [],
                     hp: DEFAULTS.HERO_HP, rescue: isCount(kit.rescue) ? kit.rescue : 0 }),
  false: (kit) => kit,
};
const upgradeKit = (kit) => KIT[isOldKit(kit)](kit);

module.exports = { upgradeRecord, upgradeKit, PRE_ECONOMY_IDS, ECONOMY_IDS, PRE_TEMPO_IDS,
                   PRE_POSITION_IDS, PRE_SPREAD_IDS, PRE_GATES_IDS };
