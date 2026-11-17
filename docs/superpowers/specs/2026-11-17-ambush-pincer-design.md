# Ambush pincer + ghost controller — design

Date: 2026-11-17. Size: medium project. Status: approved by the owner 2026-11-17; amended the same day (one config.json by sections, ghosts never stand still).
Source: game_design_document.md, "ДУХОВЕ — Поведение и Програмиране"; owner's chat of 2026-11-17.

## Why
The owner defends a captured maze by programming its ghosts. Today's AMBUSH (the
"stalker", `src/plugins/ghost-ambush`) is not drawn for intruders while it lurks.
The owner does not like a fully invisible ghost. What the owner wants instead is
**coordination**: the ambush ghost is the one that spots the intruder and organises
the other ghosts into a shared trap — a pincer that closes the way ahead and the way
behind.

Behind that sits the owner's general model: heroes and ghosts are the same kind of
thing; a hero is driven by hand, a ghost by an automatic **controller**. The
controller holds commands with priorities: the owner's command is the base, an
automatic event (an order from another ghost) overrides it while it lasts, a new
owner command overrides everything. The ambush is the first sender of such orders;
ALERT and LINK will later use the same path.

## Goals

### 1. Ghost controller (general, all owned ghosts)
Every ghost in an owned maze decides at each cell center through one controller.
Priority table (owner-approved):

| Situation | Who commands |
|---|---|
| The owner's command (the ghost's template) exists | the owner — the base |
| An automatic event arrives (e.g. an ambush order) | the event, while it lasts |
| The owner gives a new command (`tpl` / `tplClear` for that ghost) during an event | the new owner command; the event is dropped for that ghost |
| The event ends | back to the owner's last command |
| Two events at once (e.g. two ambushes) | the newer one |

- Ghosts **without** a template obey orders too (they are the owner's ghosts); with
  no order they keep today's random walk.
- An order = {from (sender ghost index), what to do (go to cell and hold / chase a
  hero), until tick}. The order is removed when its event ends or `until` passes.
- Built so a hero could later plug in as "a controller with manual commands" without
  a rewrite. Heroes and ghosts stay in separate lists for now (merging them would
  change every snapshot and break golden).

### 2. New AMBUSH (replaces the stalker; the kind stays `ghost.ambush`)
- **Visible** like every other ghost. Never hidden.
- Keeps moving around its home cell (the owner taps it, as today), within
  `GHOST_ROAM` path steps of it; it never stands still. Back home after an ambush.
- **Trigger:** an intruder (alive hero, not the owner) within `AMBUSH_RANGE` BFS cells
  (default 3) of the ambush ghost, and the ghost is not resting. Several intruders:
  the nearest, ties → lowest hero id. The ambush ghost does not lunge on its own.
- **Who joins:** the owner's ghosts within `AMBUSH_JOIN` BFS cells (default 12) of the
  intruder, the ambush ghost included. Farther ghosts keep their posts (so one
  intruder cannot pull the whole guard away from the other end of the maze).
- **The pincer** (computed once, at the trigger, from the intruder's cell and facing):
  - FRONT spot = the first junction (cell with 3+ open neighbours) walking from the
    intruder in its facing direction; BACK spot = the same, walking the opposite way.
    A dead end before any junction → that dead end is the spot.
  - Assignment, greedy and deterministic (BFS distance, ties → lowest ghost index):
    the joining ghost nearest the FRONT spot → FRONT (go there and hold); the nearest
    remaining to the BACK spot → BACK; any further ghosts → the other exits of the
    FRONT junction, then of the BACK junction (go and hold); any left over → chase.
  - The ambush ghost itself is always part of the back jaw: it chases the intruder.
    The ghost sent to BACK holds the back junction.
- **The ambush is its own event in the world, not part of the commander** (owner):
  once started, the other ghosts carry out the orders they received whatever
  happens to the commander:
  - the commander is eaten → the others go on with their orders; the ambush ends
    only by the rules below, then each returns to its own logic;
  - the owner gives the commander a new command → only the commander leaves the
    ambush; the others go on with their orders.
- **End of the ambush** (owner: escape is the only "normal" end — no time limit):
  - the intruder is farther than `AMBUSH_ESCAPE` BFS cells (default 12) from every
    joining ghost that is still in the ambush and not eaten → it escaped;
  - the intruder is caught (dead) → nothing left to trap;
  - the intruder becomes powered → see "Powered intruder".
  All its orders are removed; each ghost returns to its own command (table above).
- **Powered intruder** (owner): an intruder with an energizer does not trigger an
  ambush; instead the ghosts that would have joined flee. If the intruder gets powered
  during an ambush, the ambush stops and its ghosts flee. Fleeing is itself an event
  order (`w.fleeCell` from that hero) that lasts while the hero stays powered (or
  until it is dead / farther than `AMBUSH_ESCAPE` from them); after that each ghost
  returns to its own logic — the ambush does not resume.
- **Rest:** after an ambush ends the ambush ghost cannot trigger again for
  `AMBUSH_REST` ticks (default 200 = 10 s). While an ambush runs, other intruders do
  not retrigger it.
- Speed: normal for everyone. Who kills whom at a touch stays the siege rows' call.

### No ghost stands still (owner, 2026-11-17)
A ghost sent to a point (FRONT, BACK, an exit) walks there, then keeps moving
around it within `GHOST_ROAM` path steps (default 2); if it drifts farther it
heads back. Same for the AMBUSH ghost at home.

### Numbers (values in `src/config/config.json`, owner 2026-11-17)
Every tunable value moves into one `src/config/config.json`, grouped by part of the
game (hero, ghosts → default / per type, energizers, conquest, siege, relay), so the
owner can change it there. A `base` section holds the base values (hero speed,
one cell, one second); speeds and the catch distance are percentages of a base,
distances are in cells, times in seconds; `numbers.js` keeps the bounds, units and descriptions and checks the
JSON when the game loads. Add `GHOST_ROAM` 2.
Keep `AMBUSH_RANGE` (3, now the trigger distance; reword its description). Add
`AMBUSH_JOIN` 12, `AMBUSH_ESCAPE` 12, `AMBUSH_REST` 200. Remove
`AMBUSH_SENSE`, `AMBUSH_CREEP`, `AMBUSH_WAKE_TICKS` (the stalker's numbers).

### Texts
Player-visible texts stay English via the lang file. The AMBUSH hint in the
owner's panel changes to describe the new behaviour (en.js and bg.js).

### Data, logic, wiring (owner, 2026-11-17)
Decision tables live in JSON files (`src/config/decisions/`), as ordered rows
"if <named test> → do <named act>"; the code holds only the named tests and acts
and refuses an unknown name at load. Every part is encapsulated, MVC-like: data
(JSON), logic (pure functions), wiring (plugin hooks); a plugin touches another
only through its exported functions.

## Non-goals
- ALERT as a player-level system (world map of the mazes the player has seen, a
  flashing event, click to view that maze while the hero stays put, alerts for
  attacks on one's ghost-only mazes and for danger near one's own hero). The owner
  moved ALERT out of the ghost modifiers into this system. It needs linked mazes
  (GDD phase 2, "Картата"), which do not exist yet — a separate project, next.
- The modifiers STEALTH, RUSH, BAIT, LINK — later, on top of the controller.
- Merging heroes and ghosts into one list.
- Showing the pincer plan on screen (lines, markers) — later if wanted.

## Anti-goals
- Any change to a default game: a maze with no templates, and every existing world
  without an AMBUSH ghost, behaves and hashes exactly as today (golden unchanged).
  In particular the controller must not consume `rnd()` draws or change decisions
  when no order exists.
- Nondeterminism: orders are lockstep world state, decided only from world state;
  a late joiner's snapshot must carry them so every computer agrees.
- An invisible ghost.

## Constraints (owner's standing rules)
- No HTML in JS; templates in `index.html`. MVC + hexagonal (ports and adapters).
- No nested if-chains: function tables keyed by name, `switch`, or ordered
  `[test, act]` rows where they pay off. **Required as decision tables** (owner):
  the controller's priority (who commands a ghost), the ambush's states (trigger /
  powered → flee / end), and the pincer assignment (FRONT, BACK, other exits, chase).
- Do not touch `golden/`, `pacman-core.js`, `multiplayer-hotjoin/`, anything
  starting with `_`. No client-side storage. Numbers in `numbers.js`.
- Pure core/plugins: no DOM, no Math.random, no time.

## Approaches
1. **Orders ride in the AMBUSH ghost's own template entry**; every ghost checks
   all ambush entries before its own. Smallest, but the "controller" would live
   inside one plugin and ALERT/LINK would have to copy it.
2. **The ambush temporarily rewrites the other ghosts' templates** and restores them
   later. Fragile: unclear what to restore if the owner changes a template mid-ambush.
3. **Chosen (owner, after describing the controller model): a general ghost
   controller with an order inbox** in the core's owned-ghost decision, with the
   priority table above; the ambush plugin is the first order sender. A bit more
   core change now, but it is the owner's model and ALERT/LINK reuse it.

## Decided by the builder (my calls, the owner can change them)
- Trigger 3, join radius 12, escape 12, rest 10 s.
- Pincer spots = nearest junctions ahead and behind; front/back jaws hold their
  junction, the ambush ghost chases.
- One event slot per ghost: a newer order replaces the older one; when it ends the
  ghost goes back to the owner's command, not to the older event (follows the
  owner's table).
- An AMBUSH ghost that is carrying out another ambush's order cannot start its own.
- Extra ghosts ("other exits") hold the next junction or dead end along each other
  exit of the FRONT junction, then of the BACK junction — a wider net, not a plug
  next to the jaw.
- An intruder standing on a junction at the trigger: that cell does not count; the
  walk starts from the next cell.
- An eaten ghost (eyes) is out of the ambush and is not counted in the escape check.
- "Ghosts that would have joined" (powered intruder, no ambush) = the owner's ghosts
  within `AMBUSH_JOIN` of the intruder, as for a normal trigger; the commander's
  rest starts as after an ambush, so it does not re-order fleeing every tick.

## Left to the builder
- Where the inbox state lives in the world and the snapshot (a layer that is
  serialized only when non-empty, or entries alongside `w.tpl`), as long as default
  worlds hash unchanged and hot-join carries it.
- How "chase the intruder" and "go and hold" are expressed (reuse the existing
  ghostTarget answers: a cell key, `-1` = stay).
- Whether the `ghostHidden` hook stays in the core unused (STEALTH may want a
  minimap-only variant later) or goes.
- Rewriting the AMBUSH tests (ghost-ambush*.test.mjs, test-ghost-types.py) for the
  new behaviour; GUARD/PATROL/HUNT tests must stay green unchanged.
