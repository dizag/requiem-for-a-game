// src/lang/en/command.js — English texts: the owner's command panel.
// Merged by src/lang/en.js in a fixed order (Object.keys order).
export default {
  // command panel
  "cmd.passive": "passive",
  "cmd.aggressive": "aggressive",
  "cmd.all": "ALL",
  "cmd.none": "DESELECT ALL",
  "cmd.clear": "CLEAR",
  "cmd.jump": "ALERT (F)",
  "cmd.commanding": "Commanding: maze {n}",
  "cmd.ghostN": "GUARD {n}",
  "cmd.hintPlan": "tap the plan",
  // command panel: the guard types (DEFEND = the area patrol; the word
  // GUARD names the ships themselves, "GUARD {n}")
  "cmd.type.guard": "DEFEND",
  "cmd.type.position": "POSITION",
  "cmd.type.patrol": "PATROL",
  "cmd.type.hunt": "HUNT",
  "cmd.type.ambush": "AMBUSH",
  // the bait row: nothing to put down / a pile already lies on the cell
  "cmd.bait.none": "No item for bait",
  "cmd.bait.busy": "Something lies there",
  "cmd.bait.s.bombs": "Bomb", "cmd.bait.s.shield": "Shield", "cmd.bait.s.speed": "Boots",
  "cmd.bait.s.dash": "Dash", "cmd.bait.s.jump": "Jump", "cmd.bait.s.life": "Life",
  "cmd.mod.stealth": "Stealth",
  "cmd.mod.rush": "Rush",
  // command panel: the key under the plan (the heroes' icons)
  "cmd.key.owner": "owner",
  "cmd.key.transit": "transit",
  "cmd.key.attack": "attacker",
};
