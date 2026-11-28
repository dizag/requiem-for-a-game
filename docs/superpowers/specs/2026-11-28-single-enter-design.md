# One ENTER — design (owner 2026-11-28)

## Why
The owner plays with kids on the LAN. Today the menu offers five kinds of
entry, which is too many. The owner wants one button, and wants the mazes
that the players make to form one shared world you walk through.

## What the owner said
- There is only **ENTER**.
  - The first time, it makes your maze. The maze is added to the big world
    map, next to the others.
  - After that, ENTER takes you back into your maze.
- Every maze is a rectangle with **4 exits, one in the middle of each side**.
  This is like some original Pac-Man boards. Both forms in
  `src/config/world.json` already have this.
- When you reach an exit:
  - **If a maze is joined on that side**, you get the choice ATTACK, TRANSIT
    or BACK, as it works today (fee included). Your own maze and an empty
    square keep today's direct entry.
  - **If nothing is there**, you come out of the **opposite exit of the same
    maze**, like the Pac-Man tunnel. Today a closed portal just sends you
    back.
- The world map stays as a view: where you are, and where the others are.

## Goals
- The menu shows only ENTER, plus the map button and the name field.
- The tunnel wrap on any side that has no neighbour.
- Remove the code that only served the dropped entries.

## Non-goals
- No change to the ATTACK / TRANSIT / BACK rules, the fee, siege inside the
  game, the flags, or the 4 ghosts.
- No new maze forms.
- No change to `pacman-core.js`.
- No restarts of the :8766 / :8776 relays.

## Anti-goals
- A kid presses ENTER and lands somewhere that is not their own maze.
- The wrap desyncs the players (it must go through the lockstep like every
  other move).

## Dropped
- MY MAZE (alone)
- MY ROOM (an open maze off the map)
- The room list with JOIN / WATCH
- The "attack an owned maze" row in the menu (attacking now happens only at
  an exit)
- Solo play from the menu

This also drops the code paths that only these use: the lobby rows and their
machine states (`lobby.json` myRoom*), the openRoom / classic room shapes in
`server/join/steps-new-room.cjs`, and the `/rooms` list rows they feed. Each
removal is checked against what is still in use before it is deleted.

## Approaches
1. **Wrap decided at the moment** (picked): the relay's beyond-answer is
   "closed", so the page sends a lockstep command that moves the hero to the
   opposite portal cell, the same way portalBack is sent today. Neighbours
   can appear later, when a kid joins, so the answer must be live.
2. Wrap baked into the maze when it is made: tunnels on the sides that have
   no neighbour. Rejected, because a neighbour added later would have to
   rewrite a running maze.
3. Wrap inside the core movement. Rejected, because it touches
   `pacman-core.js` and the goldens.

## Left to the builder
- The exact name and shape of the wrap command.
- Where the opposite cell comes from (`world.json` `opposite` + `portals`).
- Which tests and fixtures go away along with the removed entries.
- Re-record goldens only if the wrap changes a recorded rule
  (`node tools/golden/record.cjs --core new`).
