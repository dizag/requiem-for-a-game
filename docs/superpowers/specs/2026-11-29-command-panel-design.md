# COMMAND panel, StarCraft-style — design (owner 2026-11-29)

## Why
The owner tried COMMAND and could not use it. You pick a ghost by clicking it
in the maze, but the ghosts move and the camera follows your hero, so you
only see part of the maze. The hint says to tap a region, and that does not
work in practice either. The owner wants it to work like StarCraft: pick the
unit from a button, then the order, then the points on a map.

## What the owner said (approved from a drawing)
The panel is one column, top to bottom:
1. **One row of 4 ghost buttons.** Each is in that ghost's colour. The
   picked ghost is outlined.
2. **Two rows of orders.**
   - Row 1: GUARD, PATROL, HUNT, AMBUSH.
   - Row 2: AGGRESSIVE, PASSIVE, STEALTH, RUSH.
   - The lit buttons show what the picked ghost is doing right now.
3. **A small plan of the whole maze, live.** It is redrawn every frame from
   the same View as the game:
   - **where each of the 4 ghosts is right now.** The picked one is bright
     and the others are faded but still visible;
   - **where my hero is**;
   - **where the opponents are**: every other hero in the maze, such as an
     attacker or someone passing through, in a colour that stands out from
     the ghosts;
   - the picked ghost's points: the route numbered and joined by a line, the
     area, or the home.
   You tap the plan to place points. (Added by the owner after the drawing.)
   - **Each hero carries two marks** (owner, 2026-11-29: "visualise whether
     he is ours or foreign (later in the clan sense) and whether he came in
     for transit or to conquer, maybe with icons"):
     - **ours or foreign:** a ring around the dot, green for ours and red
       for foreign. Today "ours" means only the maze's owner. When clans
       come, it will mean my clan, and only one function changes.
     - **why he is here:** a small icon on the dot. A house means the owner
       of this maze. Two arrows mean a transit that paid the fee. Crossed
       swords mean an attacker.
     - A small key under the plan explains the icons.
   - This needs one new View entry: the `portals` plugin gives
     `{transit: [seats]}`. That plugin already keeps this list, it just
     never shows it. This is a read-only addition. No rule and no wire
     command changes.
4. At the bottom, **CLEAR** and **CLOSE**.

The game keeps running behind the panel.

## Behaviour (proposed to the owner, accepted with "Да, така")
- **No APPLY button.** Every press of an order or a point takes effect at
  once.
- **PATROL:** each tap on the plan adds a point. The route is sent once it
  has at least `ROUTE_MIN` points, and sent again with every new point, up
  to `ROUTE_MAX`.
- **AMBUSH:** one tap sets the home, and another tap moves it.
- **GUARD:** one tap sets the centre. The area is the square of ±`GUARD_HALF`
  cells around it, kept inside the maze, and the plan draws it.
- **HUNT:** needs no points and is sent as soon as you press it.
- **AGGRESSIVE / PASSIVE:** these are the `onDetect` of GUARD and PATROL,
  and changing one sends the order again. For HUNT and AMBUSH they do
  nothing.
- **STEALTH / RUSH:** each toggles the ghost's modifier. Pressing the lit
  one again sets it back to none. The modifier is sent after the order, as
  today.
- **CLEAR** sends `tplClear` for the picked ghost and empties its points.
- **A tap on a wall cell** of the plan adds nothing.

## Goals
- Picking a ghost and giving an order never needs a click in the big maze.
- You can see the whole maze, where the ghosts and the opponents are right
  now, and the picked ghost's current order, at a glance.

## Non-goals
- No change to the wire commands (`tpl`, `mod`, `tplClear`, `own`), the
  ghost plugins, or `pacman-core.js`.
- No pause.
- No new ghost types.

## Anti-goals
- An order goes to a ghost other than the one that is lit.
- Tapping the plan moves my hero or clicks through to the game.
- The plan lags behind the game.
- A hero missing from the plan. Every live hero is shown, even under the
  spawn shield (owner, 2026-11-29).

## Approaches
1. **Plan inside the panel** (picked, owner's choice): the panel draws its
   own small plan of the whole maze. It reuses the ghost plugins' own
   `drawRegion` / `drawRoute` / `drawHome` at a small cell size.
2. **Taps in the big maze** (today): rejected. You only see part of the
   maze, and the ghosts move under your finger.
3. **A full-screen pause map:** rejected. The owner wants the game to keep
   running.

Layouts A, B and C (a bar at the bottom, a side panel, a big centred plan)
were shown, and the owner chose this one-column form instead.

## Calls I made (the owner can overrule)
- **The detect range is no longer set in the panel.** It uses the config
  default `commands.range.default`; add it if missing. Two rows of orders
  leave no room for a number field.
- **GUARD is a square, not a circle.** The core's guard area is a
  rectangle, so the plan draws a square. The size is the new config number
  `commands.guard.half` (default 3).
- **The ghost's current order** is read from the ghost plugins' View
  entries (`ghost-patrol` region, `ghost-route` route, `ghost-ambush` home,
  `ghost-mods` mod), which are there while the panel is open. How HUNT is
  shown is up to the builder.
- **New text keys** go in `src/lang` (ghost names or numbers, CLOSE). The
  old APPLY / CLEAR ROUTE / range keys go if nothing else uses them.

## Constraints
- The markup lives in `index.html` templates, with no HTML in JS.
- Dispatch tables, files under 300 lines.
- Numbers go in `numbers-table.js` and `config.json`; texts go through the
  text port.
- The plan's drawing stays in the hud-dom adapter: a new small file next to
  `command-panel.js`.

## Left to the builder
- How to split `command-panel.js` and `command-panel-rules.js`, for example
  into rules, the plan, and the panel.
- The plan's pixel size and how it fits on a phone.
- Which old tests change. `test-b0/owned-app.test.mjs` uses `applyIntents`.
