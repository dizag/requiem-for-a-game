# Ghost types — short design

Date: 2026-11-16. Size: small-to-medium change. Status: waiting for the owner's approval.
Source: game_design_document.md, section "ДУХОВЕ — Поведение и Програмиране", base types table.

## Why
The owner defends a captured maze by programming its ghosts (GDD: one base type per
ghost). Today there is one template, `ghost.patrol` (src/plugins/ghost-patrol): the
ghost wanders inside a rectangle and reacts to an intruder within 1..8 cells (chases
or flees). That is the GDD's **GUARD**, not its PATROL. This change gives the owner
all four GDD base types.

## Goals
Four base types in the owner's command panel, one per ghost:

| Type | What the ghost does |
|---|---|
| GUARD | Today's template, unchanged: wanders in its area, reacts to an intruder within `range` cells (aggressive = chase, passive = flee). Only the button label changes to GUARD. |
| PATROL | Walks a route of 2–6 cells the owner taps, in order, then loops back to the first. An intruder within `range` cells: aggressive chases / passive flees; when it is gone the ghost goes back to the next route point. |
| HUNT | Chases the nearest intruder anywhere in the maze (BFS path, "global visibility"). No intruder: goes home to its start cell. Moves at `HUNT_GSPD` ‰ of normal ghost speed (default 850): the price for seeing everything. |
| AMBUSH | Sits still on one cell the owner taps and is not drawn for intruders. An intruder within `AMBUSH_RANGE` cells (default 3) wakes it: it becomes visible and chases for `AMBUSH_WAKE_TICKS` (default 200 = 10 s), then returns to its cell and hides again. |

- Who kills whom at a touch stays the siege rows' call (no new touch rules).
- "Intruder" = any alive hero who is not the owner (same as GUARD today).
- New numbers go into `src/config/numbers.js`: HUNT_GSPD 850, AMBUSH_RANGE 3,
  AMBUSH_WAKE_TICKS 200. The route length 2..6 is a limit of the command and stays
  in code, like GUARD's range 1..8.
- Player-visible text (GUARD, PATROL, HUNT, AMBUSH, hints) in English via the lang file.

## Non-goals
- Modifiers (BAIT, ALERT, STEALTH, RUSH, LINK) — next round, on top of these types.
- If/then rules (toll, cargo, clan) — with the toll/clan phase.
- Ghost tokens / prices for types.
- Drag-and-drop programming with a preview animation — the panel stays click/drag.

## Anti-goals
- Any change to a default game: a maze with no templates, and every existing GUARD
  (`ghost.patrol`) world, behaves and hashes exactly as today (golden unchanged).
- Real secrecy for AMBUSH: in lockstep every computer knows where every ghost is;
  "hidden" is only not drawing it for intruders. Acceptable now; noted.

## Approaches
1. **Chosen: one plugin per new type, beside ghost-patrol** (`ghost-route`,
   `ghost-hunt`, `ghost-ambush`), each a template like `ghost.patrol` (check / make /
   valid / ghostTarget hook), registered in src/plugins/index.js. The existing `tpl`
   command already finds a template by kind. Small, separate, each testable alone;
   follows the hexagonal plugin pattern already in use.
2. One "ghost-types" plugin holding all four: fewer files, but one big file and the
   GUARD code would move (risk to golden hashes).
3. Rename `ghost.patrol` to `ghost.guard` in code: cleaner names, but breaks saved
   worlds and tests for no gain to the player — rejected; only the label changes.

## Decided by the builder (my calls, the owner can change them)
- HUNT is slower (850 ‰) so a single hunter is beatable; AMBUSH wake 10 s, range 3.
- AMBUSH speed while awake = normal ghost speed.
- PATROL route points must be open, reachable cells; consecutive points need not be
  adjacent (the ghost walks the BFS path between them).
- The speed and hidden flag of HUNT/AMBUSH are not in the snapshot beyond the
  template entry (AMBUSH's `awakeUntil` tick rides in the template entry, like GUARD's
  `tgt`).

## Left to the builder
How the core applies a per-ghost speed factor (a hook vs. a field) as long as default
worlds hash unchanged; panel layout for the type picker.
