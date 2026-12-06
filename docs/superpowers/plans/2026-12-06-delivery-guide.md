# Delivery guide (glowing door + arrow) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** While a player carries a mission package, the door (portal) to go through glows in the maze, an arrow by the hero points at it, the window says "Follow the glowing door · N mazes to go", and the world map marks the destination with a star.

**Architecture:** A pure helper (`src/app/mission/way.js`) turns {here, dest} into a side (N/S first, then E/W) and a count of mazes left. `MissionWiring.goal()` exposes {side, dest} while carrying. The canvas renderer gets `opts.goal()` (side or null) and `opts.portal` (the terrain's PORTAL value), finds that border's portal cell in `v.maze` and draws the glow and the arrow from a new `render-canvas2d/guide.js`. The world map model marks the dest cell `goal: true`; its painter draws a star; the controller keeps the last map message so a mission change can redraw.

**Tech Stack:** plain ES modules, canvas 2D, node:test.

**Spec:** `docs/superpowers/specs/2026-12-06-delivery-guide-design.md`

## Global Constraints

- Never touch `pacman-core.js`; the core learns nothing about missions.
- Files under 300 lines (`render.js` is at 292: add at most ~6 lines there, the rest goes to `guide.js`).
- Dispatch tables, no nested ifs; no HTML in JS.
- Every new number: a row in `src/config/numbers-table.js` + a value in `src/config/config.json`.
- **Deviation at build time (2026-12-06):** the guide's sizes (door glow, pulse, arrow size and gap) went into the theme (`assets-pixelnight/theme.js`, `guide: {...}`), like `art` and `notice`, not numbers-table: the DEFAULTS numbers are part of the session hash, and how a picture looks must not change it. No game rule changed.
- Colours in `src/adapters/assets-pixelnight/theme.js` (keep out of r 50..100 / g>190 / b>235 window).
- Player texts in `src/lang/en.js` + `src/lang/bg.js`.
- Unit tests one file at a time: `o=$(node --test --test-reporter=tap test-b0/<f>.test.mjs 2>&1); echo "$o" | grep -E '^# (pass|fail)'`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`; branch `delivery-guide`; never push.

## Review Focus

- Not carrying (no mission, paid, gone): no glow, no arrow, no star.
- In the destination square (here = dest): no door, no arrow (delivery happens on entry).
- `here` unknown (no map message yet): no door/arrow; the window keeps "Where: square x, y".
- A maze form whose border on that side has no portal cell: nothing drawn, no throw.
- Arrow when the door is right under the hero (distance ~0): no NaN, nothing drawn.

---

### Task 1: The way, said as "follow the door"

**Files:** Modify `src/app/mission/way.js`, `src/app/mission/model.js`, `src/app/mission/wiring.js`, `src/lang/en.js`, `src/lang/bg.js`, `test-b0/mission-app.test.mjs`.

**Interfaces — Produces:**
- `goalSide(here, dest) -> "N"|"S"|"E"|"W"|null` (null when either is not a square or here = dest; dy≠0 wins: dy<0 → "N", dy>0 → "S"; else dx>0 → "E", dx<0 → "W").
- `mazesLeft(here, dest) -> number` = |dx|+|dy|.
- `wayTo(here, dest)`: dest not a square → null; here unknown → `mission.wayAt {x,y}` (unchanged); here = dest → `mission.wayHere`; else `mission.follow1` when 1 left, `mission.follow {n}` otherwise.
- `MissionModel.dest` getter: the carried dest {x,y} in phase "carry", else null.
- `MissionWiring.goal() -> {side, dest} | null` (null unless carrying and side known).
- Lang: en `mission.follow` "Follow the glowing door 📦 · {n} mazes to go", `mission.follow1` "Follow the glowing door 📦 · the next maze"; bg "Следвай светещата врата 📦 · още {n} лабиринта", "Следвай светещата врата 📦 · следващият лабиринт". Drop the leg keys (`mission.way`, `way2`, `north…west1`) from both files.

- [ ] Rewrite the test "way line says the way from my square": TAKEN dest {2,-1}; from {0,0} → "Follow the glowing door 📦 · 3 mazes to go"; from {2,-2} → "… · the next maze"; from {2,-1} → "Where: this maze"; bg from {0,0} → "Следвай светещата врата 📦 · още 3 лабиринта". Add test "goalSide: north/south first, then east/west": `goalSide({x:0,y:0},{x:2,y:-1})==="N"`, `({x:0,y:-1},{x:2,y:-1})==="E"`, `({x:3,y:0},{x:0,y:0})==="W"`, `({x:0,y:0},{x:0,y:2})==="S"`, same square → null, here null → null. Add test "goal() only while carrying": a wiring with fake view/timers and here {0,0}: before taken → null; after TAKEN → `{side:"N", dest:{x:2,y:-1}}`; after `{t:"mission",id:"m1",paid:150}` → null.
- [ ] Run the file; expect fail.
- [ ] Implement; run; expect pass. Commit.

### Task 2: The glowing door and the arrow in the maze

**Files:** Create `src/adapters/render-canvas2d/guide.js`, `test-b0/delivery-guide.test.mjs`. Modify `render.js`, `theme.js` (`guide: { door, arrow, rim }`), `numbers-table.js` + `config.json` (`"guide": { "arrowGap": 46, "arrowSize": 16, "pulse": 0.4 }` → `GUIDE_ARROW_GAP` px plain 10..200, `GUIDE_ARROW_SIZE` px plain 4..60, `GUIDE_PULSE_MS` secMs 100..5000), `src/app/main.js`.

**Interfaces — Consumes:** `MissionWiring.goal()`. **Produces:**
- `doorCell(v, side, portal) -> {x,y}|null`: the cell with `v.maze[i] === portal` on that border (N: y=0, S: y=rows-1, W: x=0, E: x=cols-1; a side table, not ifs).
- `drawDoor(ctx, G, cell, simMs, CELL)` — world space: a pulsing filled square + rim in `G.door`/`G.rim` (alpha 0.35..1 by `simMs / pulseMs`) and a small package box on it.
- `arrowAt(anchor, door, gap) -> {x, y, ang}|null`: point `gap` px from anchor toward door, angle; null when the door is within `gap` px.
- `drawArrow(ctx, G, at, size)` — screen space triangle in `G.arrow`.
- `createCanvas2D` opts: `goal: () => side|null`, `portal: number`, `guide: {gap, size, pulseMs}`.

- [ ] Tests: `doorCell` on a 5×4 maze with 2 at (2,0) and (4,2): N→(2,0), E→(4,2), S→null, bad side→null; `arrowAt([100,100],[100,0],46)` → x 100, y 54, ang −π/2 (±1e-9); `arrowAt([100,100],[100,90],46)` → null; a frame of `createCanvas2D` with a recording ctx, a View whose maze has a portal and `goal: () => "N"` draws (fillStyle `guide.door` seen); with `goal: () => null` it is not seen.
- [ ] Run; expect fail. Implement (render.js: after `drawSiege` inside the world-space block call door; after the north marker call arrow, using its own `toScreen`). main.js: pass `goal: () => mission.goal()?.side ?? null` (mission is built later; the closure is read per frame), `portal: TERRAIN.PORTAL` (import `CELL as TERRAIN` from `../core/layers/terrain.js` as admin does), `guide: { gap: DEFAULTS.GUIDE_ARROW_GAP, size: DEFAULTS.GUIDE_ARROW_SIZE, pulseMs: DEFAULTS.GUIDE_PULSE_MS }`. Run; pass. Commit.

### Task 3: The star on the world map

**Files:** Modify `src/app/worldmap/model.js`, `controller.js`, `wiring.js`, `src/adapters/render-canvas2d/world-map.js`, `theme.js` (`worldmap.goal`), `src/app/main.js`, `test-b0/worldmap.test.mjs`.

**Interfaces — Produces:** `mapModel(msg, goal = null)` — each cell gets `goal: boolean` (true on the cell at goal {x,y}); `controller.redraw()` renders the last map message again; `WorldMapWiring({..., goal})` passes `goal()` to the model; `WorldMapWiring.redraw()`. Painter: a 5-point star in `P.goal` on a goal cell. main.js: `goal: () => mission.goal()?.dest ?? null`; econ `mission: (m) => { mission.onMsg(m); worldMap.redraw(); }`.

- [ ] Tests: `mapModel(MSG, {x:1,y:0}).cells` → exactly that cell has `goal: true`; no goal → all false; update the "no CID" keys list to include "goal"; controller: `onMap(msg)` then `redraw()` renders twice.
- [ ] Run; fail. Implement; pass. Commit.

### Task 4: Live check

- [ ] `sh deploy/dev-up.sh`; open http://127.0.0.1:8787 in the browser pane, play until a package spawns (or with two tabs), pick it up; see the window line, the glowing door, the arrow (turn the hero: the arrow keeps pointing at the door), the star on MAP. Walk through the door: the next maze glows its next door. Fix what looks wrong; rerun the touched unit test files; commit.
