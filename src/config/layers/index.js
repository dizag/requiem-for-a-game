// layers/index.js — the base game's machine tables (state machine). Each key
// is a layer: states (the state definitions, src/core/machine/states.js),
// speed (Task 5) and interaction (Task 6: what a collision or a cell entry
// does, keyed interaction[event][a][b][mode][rel][shield][aState][bState][tpl];
// the siege and towers plugins add their rows) and movement (Task 7: what a
// blocked step does, movement[state][hero|ghost][onBlock]: stop, reverse or
// pass; the block itself is the interaction layer's verdict, machine/probe.js) and
// ghostBehavior (Task 8: which target method turns a ghost at a cell center,
// ghostBehavior[state].ghost.target, by the ghost's one behavior state of
// states.json: obeying / templated / roaming in owned, panicking / fleeing /
// straying / chasing / wanderDot / wanderOpen in classic; the methods and
// checks are in src/core/machine/ghost-aim.js) and timers (Task 9: the
// per-tick timers, timers[state][world|hero|ghost][tick|schedule|substep|
// cool]; the phase order is the note in timers.json, the methods and checks
// are in src/core/machine/timers.js; siege, ghost-orders and ghost-ambush
// add their old onTick as world.tick rows of their own states) and spawn
// (Task 10: a new ghost, a repelled ghost's eyes, the random energizers,
// spawn[state][world|ghost|cell][prop]; the methods and checks are in
// src/core/machine/spawn.js; towers adds cell.kind and world.reserved) and goals
// (Task 11: how a run ends, goals[state].world[dots|death|pending]: win,
// over, cool, conquered by exclusive states; the methods and checks are in
// src/core/machine/goals.js; towers adds world.pending, its untaken
// towers, instead of the old hook winCheck) and seats (Task 12: a seat
// event, seats[state][hero][in|out|away|back]: the core's row under
// seatFree, a plugin's under its own state, exclusive by seatClaimed; the
// methods and checks are in src/core/machine/seats.js; siege takes its
// events instead of the old hooks onSeatIn/Out/Away/Back) and lifecycle
// (Task 13: a hero at a cell centre turns by want or stops at a wall, a
// stopped hero resumes, a victim dies, the attempt's start, reset and the
// owned shape, a command, lifecycle[state][hero|world|seat][event] by
// exclusive states; the methods and checks are in
// src/core/machine/lifecycle.js; was sim.js decideHero / resumeCheck /
// takeStart / resetAttempt / enterOwned / makeOwned / applyCmd) and
// visibility (Task 14: whether a viewer is shown a ghost at a place,
// visibility[state][ghost][maze|minimap] by the exclusive states visOwner /
// visStealth / visPlain; read only by the View through
// src/core/visibility.js, never by the sim; the methods and checks are in
// src/core/machine/visibility.js; was src/config/decisions/visibility.json)
// and lobby (Task 15: the state of the lobby's MY ROOM row,
// lobby[state][room][mine] by the exclusive states myRoomNone / myRoomDone /
// myRoomLive; read only by src/app/lobby/model.js myRoomState, never by the
// sim; the methods and checks are in src/core/machine/lobby.js; was
// src/config/decisions/lobby.json) and intent (final review, spec line 90:
// what a seat's input code does to its hero at a play tick's start,
// intent[state][hero][none|left|right|back], the code read as a name
// through units.js INTENT; the methods are in src/core/machine/intent.js;
// was sim.js tick()'s chain on the code) and passage (cells-as-data Task 2:
// which terrain kinds (src/config/cells.json terrain) an actor may enter,
// passage.default[hero|ghost][terrain] -> open | shut, only the default
// state; asked once per (actor, terrain kind in the maze) by
// src/core/cells.js passageGrid when the world is built, read as
// w.canEnter(who, x, y) and w.cell; the methods are in
// src/core/machine/methods.js).
// Plugins add rows of their own through their `tables` key
// (plugins.js bundle.machine): ghost-hunt the "hunt" state and its speed row,
// ghost-mods the "rush" state and its row; ghost-orders the layer ghostOrder
// (an ordered ghost's answer), the template plugins the layer ghostTemplate
// (a templated ghost's aim and target), ghost-ambush the layers ambushEvent,
// ambushTrigger and pincer. Base rows name only base checks.
// Pure data: no DOM, no Math.random, no time.
import states from "./states.json" with { type: "json" };
import speed from "./speed.json" with { type: "json" };
import interaction from "./interaction.json" with { type: "json" };
import movement from "./movement.json" with { type: "json" };
import ghostBehavior from "./ghostBehavior.json" with { type: "json" };
import timers from "./timers.json" with { type: "json" };
import spawn from "./spawn.json" with { type: "json" };
import goals from "./goals.json" with { type: "json" };
import seats from "./seats.json" with { type: "json" };
import lifecycle from "./lifecycle.json" with { type: "json" };
import visibility from "./visibility.json" with { type: "json" };
import lobby from "./lobby.json" with { type: "json" };
import intent from "./intent.json" with { type: "json" };
import passage from "./passage.json" with { type: "json" };

export const BASE_TABLES = Object.freeze({ states, speed, interaction, movement, ghostBehavior, timers, spawn, goals, seats, lifecycle, visibility, lobby, intent, passage });
