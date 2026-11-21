// mission-rooms.cjs — hasMission(r): the room runs the mission plugin
// (src/plugins/mission), the only one that applies the relay's kit, give
// and pkg* commands. In any other room those stamps would be dead
// commands, so the relay stamps none there (economy T9/T10 fix: the kit
// stays on the relay, the next mission room's kit stamp gives it).
"use strict";

const MISSION_PLUGIN = "mission";
// stateless: r.plugins is the room's plugin ids (steps-new-room, room-sleep)
const hasMission = (r) => !!r && Array.isArray(r.plugins) && r.plugins.includes(MISSION_PLUGIN);

module.exports = { hasMission };
