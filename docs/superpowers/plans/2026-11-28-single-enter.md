# One ENTER Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The lobby has a single ENTER button that takes you into your own maze on the world map. A maze exit with no neighbour wraps you out of the opposite exit, like the Pac-Man tunnel. The dropped entries and their code go.

**Architecture:**
- **Exits.** A new lockstep command, `portalWrap`, goes in the portals plugin. The page's portal controller sends it where it sends `portalBack` today, for a closed portal (the relay answered `to: null`).
- **ENTER.** It is the existing `maze` pick, which opens the home square as an open square. The relay already places the square next to a neighbour.
- **Lobby.** It draws only ENTER (plus refusal and error lines).
- **Removed.** The MY ROOM machinery (lobby states, the `openRoom` shape, `/rooms` row flags) and the JOIN / WATCH / owned rows go.

**Tech Stack:** Plain ES modules (browser) and CommonJS (relay). Tests use `node --test`.

**Spec:** `docs/superpowers/specs/2026-11-28-single-enter-design.md`

## Global Constraints
- Never edit `pacman-core.js`.
- Never restart the relays on :8766 / :8776.
- Never kill or alter the auth proxy on 127.0.0.1:8080.
- Files stay under 300 lines.
- Branch with dispatch tables (`{key: fn}[k]()`), not nested `if`s.
- No HTML strings in JS; markup lives in `index.html` `<template>`s.
- Player-facing text comes through lang keys:
  - English: `src/lang/en/*.js`
  - Bulgarian: `src/lang/bg.js`
- Numbers:
  - Gameplay numbers go in `src/config/config.json` + `numbers-table.js`.
  - Relay-only numbers go in `src/config/relay-numbers.cjs`.
- Testing:
  - Run only the tests a task names. Never run the whole ~1500.
  - Run test files one at a time, never two `node --test` in parallel, because the relay ports clash.
- Rebuild the dev server with `sh deploy/dev-up.sh`.
- Commits:
  - End each one with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
  - Never push.
- Golden re-records (`node tools/golden/record.cjs --core new`) only for an intended rule change, and the task says so.
- The ATTACK / TRANSIT / BACK choice, the fee, the siege, the flags and the towers are unchanged.
- Leave the legacy page alone: `pacman-scroll-maze.html` and `pac-rooms.js`.

## Review Focus
1. **Map without portals.** A maze whose form has no portal on the opposite side, e.g. a map file without `@` cells. `portalWrap` must still bring the hero back; it falls back to its own side, like `portalBack`. Never leave the hero parked forever. Tested in Task 1.
2. **Wrap while another player is in the room.** Both pages must see the same tick and cell, because it is a lockstep command. Covered by `applyCmd` determinism plus the checksum test in Task 1.
3. **ENTER pressed twice, or after a reload.** It must land in the same home square, not a new one. This is `net.home()` by CID, and is checked live in Task 4.
4. **A refused entry.** Example: PRIVATE MAZE. The refusal line must still show above ENTER. Tested in Task 3.
5. **Ghost count in an ENTER maze.** It is 4 (`OPEN_MAZE_GHOSTS`), not the old 1-seat pin. Tested in Task 2.

---

### Task 1: `portalWrap` — the tunnel at a closed exit

**Files:**
- Modify: `src/plugins/portals/index.js`
  - Add the cmd and update the header comment.
  - If the file goes over 300 lines, move the pure cell helpers (`terrainIs`, `onBoard`, `sideOf`, `portalOn`, `insideOf`, `backCell`, `placeInside`) to a new `src/plugins/portals/cells.js`.
- Modify: `src/app/portal/controller.js`
  - `WHOSE.closed` becomes `() => wrap()`.
  - `wrap()` hides the view, sets phase `"back"` and sends `{ k: "portalWrap" }`.
- Test:
  - `test-b0/portals.test.mjs`
  - `test-b0/portal-app.test.mjs`
  - `test-b0/cmds.test.mjs`
  - `test-b0/plugins.test.mjs` (the sessionHash covers cmd keys)

**Interfaces:**
- Produces: the cmd `portalWrap {}`.
  - `check(w, seat)`: the seat is parked and has a hero.
  - `apply`: the hero goes to `backCell(w, WORLD.opposite[side])`, heading away from that portal, alive, standing, unparked. If that cell is `null`, it uses `backCell(w, side)` instead. Pick between the two with a table on `null`, as `NO_PORTAL` does.

- [ ] **Step 1: Write failing tests**
  - In `portals.test.mjs`, reuse the file's existing park helper with the `pacman-28x31-portals` form.
    - `"portalWrap: parked at W comes out inside E, heading away"`:
      - park seat 0 at the W portal `[0,15]`;
      - `w.applyCmd(0,{k:"portalWrap"}) === true`;
      - the hero is at the floor neighbour of `[27,15]` (x, y in cells), `alive === true`, `moving === false`;
      - the heading equals the direction from `[27,15]` to that cell;
      - `w.layerState.portals.parked[0] === undefined`.
    - `"portalWrap: N comes out at S"`: the same for `[14,0]` → inside of `[14,30]`.
    - `"portalWrap: not parked is refused"`: `applyCmd(0,{k:"portalWrap"}) === false`.
    - `"portalWrap: no opposite portal falls back to its own side"`:
      - build a world on a layout with a single W portal (an inline layout string in the test);
      - park at W, wrap;
      - the hero is on W's floor neighbour.
    - `"portalWrap is deterministic"`:
      - two worlds, same seed, same park + wrap on the same tick;
      - equal `w.checksum()` (or this file's existing hash helper).
  - In `portal-app.test.mjs`:
    - change the closed-portal tests (today they expect `[{ k: "portalBack" }]` at lines ~98, ~117, ~236 for the `to: null` case) to expect `[{ k: "portalWrap" }]`;
    - BACK from the choice panel still sends `portalBack`.
  - In `cmds.test.mjs`: add `"portalWrap"` to the sorted key list at line 56.

- [ ] **Step 2:** Run each file. Expected: FAIL on the new and changed assertions.
  - `node --test test-b0/portals.test.mjs`
  - `node --test test-b0/portal-app.test.mjs`
  - `node --test test-b0/cmds.test.mjs`

- [ ] **Step 3:** Implement the cmd and the controller change described above.

- [ ] **Step 4:** Run the three files again, then:
  - `node --test test-b0/plugins.test.mjs`. The sessionHash number changes because the cmd keys are hashed. Update the expected number, and turn the old value into a `notEqual`, the way the towers change did.
  - `node --test test-b0/golden-new.test.mjs`. If it fails only on the sessionHash, re-record with `node tools/golden/record.cjs --core new` (an intended change: a new cmd). If any other value changes, stop and report.

- [ ] **Step 5:** Commit: `portals: portalWrap — a closed exit comes out of the opposite one (owner 2026-11-28)`.

### Task 2: the relay — one open maze shape, 4 ghosts

**Files:**
- Modify: `server/join/steps-new-room.cjs`
  - Remove the `openRoom` shape (`shapeOf` returns `{sieged, openSq, nSeat, hotOn}`).
  - Remove the `if (openRoom)` block (~160-167) and the line at 174.
  - An `openSq` room gets `r.worldOpts = { ...r.worldOpts, ghosts: OPEN_MAZE_GHOSTS }` instead of `f.conquests.pinGhosts(r)`.
  - The `sieged` branch keeps `pinGhosts`.
- Modify: `src/config/relay-numbers.cjs`
  - Rename `MY_ROOM_GHOSTS: 4` to `OPEN_MAZE_GHOSTS: 4`.
  - Its comment: "the ghosts of an open square (ENTER's maze, a cold square)".
- Modify: `server/http/routes.cjs` (~140-146)
  - Drop the `r.openRoom` exceptions: a `conquest` room is never listed.
  - Keep the `owned` and plain-room listing; legacy and tests still read `/rooms`.
- Delete: `test-b0/open-room.test.mjs`
- Rewrite: `test-b0/my-room-ghosts.test.mjs` as `test-b0/open-maze-ghosts.test.mjs`
  - Same fake-deps pattern.
  - Drive `newRoom` with an `openSq` ctx: `mRules` defined, `sqc` with `owner === ws.cid`, `conquest` true.
- Check: `test-b0/maps.test.mjs` and `test-b0/world-open.test.mjs`. Update every assertion that pinned the open square to the 1-seat ghost count.

**Interfaces:**
- Consumes: nothing new.
- Produces: an ENTER room (kind `conquest`, open, `SIEGE_SEATS` seats) whose world has 4 ghosts.

- [ ] **Step 1:** Write `open-maze-ghosts.test.mjs`:
  - `"an open square opens with OPEN_MAZE_GHOSTS ghosts"`: `r.worldOpts.ghosts === 4`, and the world built from it has 4 ghosts (use `test-b0/fixtures/core.mjs` `createWorld`).
  - `"a sieged maze keeps the pinned count"`: `pinGhosts` is called, so `worldOpts.ghosts` is not 4.
  - `"open:true on a create is no longer a shape"`: it is a classic room. `r.open` is not set and the kind is not `conquest`.
- [ ] **Step 2:** Run: `node --test test-b0/open-maze-ghosts.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement the changes listed above.
- [ ] **Step 4:** Run these, one at a time. Expected: all PASS.
  - `node --test test-b0/open-maze-ghosts.test.mjs`
  - `node --test test-b0/maps.test.mjs`
  - `node --test test-b0/world-open.test.mjs`
  - `node --test test-b0/portal-entry.test.mjs`
- [ ] **Step 5:** Commit: `relay: one open maze shape (ENTER's square) with 4 ghosts; MY ROOM shape removed`.

### Task 3: the lobby — only ENTER

**Files:**
- Modify: `src/app/lobby/model.js`
  - `rowsOf(S)` returns `[...errors, enterRow(S)]`.
  - `enterRow` is a `pickRow("maze", "maze", t("lobby.enter"), S.owned ? t("conquest.won") : t("lobby.enterSub"))`.
  - Remove `ownedRow`, `ownedRowOf`, `roomRow`, `LISTED`, `MY_ROOM`, `myRoomState`, `LOBBY`, the `myRoom` and `mine` updates, `S.mine`, `S.mineSet`, `S.home` and `WORD`.
  - Keep `rowActions` only if `grep -rn rowActions src server` finds a non-test importer besides `pac-rooms.js`, which does not import it. Otherwise delete it.
- Modify: `src/app/lobby/commands.js`
  - Keep `refresh`, `close`, `maze`, `nick`.
  - Delete `create`, `join`, `watch`, `enter`.
  - Keep `refresh` only because `onRooms` feeds other parts. Check `grep -rn onRooms src`; if nothing reads it, remove `refresh`, the 2 s timer in `src/app/lobby.js` and the REFRESH button.
- Modify: `src/app/lobby/view.js`
  - `TPL` keeps `error` and `maze`.
  - Remove `lobbyRoomTpl` and `lobbyDeadTpl` from `TPL`, and from `index.html` if nothing else clones them.
- Modify: `src/app/lobby.js`. Drop the `mine` and `myRoom` wiring: find every `store.apply("mine"`, `"myRoom"` and every caller.
- Delete:
  - `src/config/layers/lobby.json`
  - `src/core/machine/lobby.js`
  - their entries in `src/config/layers/index.js` and in any machine method or check registry that imports them (find them with `grep -rn "machine/lobby" src`)
- Lang:
  - `src/lang/en/lobby.js`:
    - add `"lobby.enter": "ENTER"` (it may already exist; reuse it);
    - add `"lobby.enterSub": "your maze on the world map · others can come in"`;
    - remove `lobby.myMaze*`, `lobby.myRoom*`, `lobby.join`, `lobby.watchOnly`, `lobby.full`, `lobby.stalled`, `lobby.live`, `lobby.open`, `lobby.underAttack`, `lobby.conquered`, `lobby.attack` — each only if grep finds no other user.
  - `src/lang/bg.js`:
    - `"lobby.enter": "ВЛЕЗ"`;
    - `"lobby.enterSub": "твоят лабиринт на картата · другите могат да влязат"`;
    - the same removals.
- Tests:
  - Rewrite `test-b0/lobby-model.test.mjs` to the new `rowsOf`.
  - Delete `test-b0/lobby-owned-pick.test.mjs`.
  - Fix every other test that imports a removed name (`grep -rln "myRoomState\|ownedRow\|rowActions\|lobby.json\|machine/lobby" test-b0`).

**Interfaces:**
- Consumes: the session opener's `play({kind:"maze"})` (unchanged).
- Produces: `rowsOf(S) -> Array<row>` with exactly one non-error row, `{kind:"maze", actions:[{x:"maze"}]}`.

- [ ] **Step 1:** Write the failing tests in `lobby-model.test.mjs`:
  - `"rowsOf: only ENTER"`: `rowsOf(initial())` has length 1, `kind "maze"`, label `t("lobby.enter")`.
  - `"rowsOf: a refusal shows above ENTER"`: `rowsOf(update.refused(initial(),"refused.private"))` gives `[error, maze]`.
  - `"rowsOf: rooms on the list add no rows"`: rooms with an owned and a plain row still give length 1.
  - `"commands: only refresh/close/maze/nick"` (or `close/maze/nick` if `refresh` was removed): `Object.keys(createCommands(ctx)).sort()`.
- [ ] **Step 2:** Run: `node --test test-b0/lobby-model.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement the removals and the ENTER row listed above.
- [ ] **Step 4:** Run, one at a time. Expected: all PASS, and grep finds no remaining import of a deleted file.
  - `node --test test-b0/lobby-model.test.mjs`
  - `node --test test-b0/layer-*.test.mjs` (the layer loader lists layers)
  - each test file the grep in "Tests" above named
- [ ] **Step 5:** Commit: `lobby: only ENTER — your maze on the world map (owner 2026-11-28)`.

### Task 4: session opener cleanup + live check

**Files:**
- Modify: `src/app/session/session-opener.js`
  - Remove the `open` pass-through (`...(pick.open ? { open: true } : {})`) and its comment.
  - Keep the `solo`, `join`, `watch` and `create` kinds: the portal transfer (`join` + via), the alert bar and the tests use them.
  - Update the pick comment to name who uses each.
- Modify: `src/adapters/net-relay/relay-socket.js`. Drop `open` from the create message if it is sent only for MY ROOM (check with grep).
- Test: `test-b0/` files that import `session-opener` (find with `grep -rln session-opener test-b0`).

- [ ] **Step 1:** Run the session-opener tests. Expected: PASS before the change, as a baseline.
- [ ] **Step 2:** Make the removals.
- [ ] **Step 3:** Run them again. Expected: PASS.
- [ ] **Step 4:** Live check.
  - Run `sh deploy/dev-up.sh`. Open http://127.0.0.1:8787 in two browser tabs.
  - Tab A presses ENTER and lands in its maze.
  - Tab B presses ENTER, gets its own maze, and sees A's square beside its own on the map.
  - In A, walk into an exit with no neighbour: you come out of the opposite side.
  - Walk into the exit toward B: the ATTACK / TRANSIT / BACK panel shows.
  - Reload A and press ENTER: you land in the same square.
- [ ] **Step 5:** Commit: `session: drop MY ROOM's open flag`.

---

## Rulings (planner's calls, for the owner to check)
- **ENTER's maze has 4 ghosts.** The owner chose 4 for MY ROOM, which ENTER replaces. A cold square opened by anyone gets 4 too, because it is the same open-square shape.
- **The relay keeps plain classic rooms.** The lockstep tests and harnesses (`test-net.js`, `test-lan4.py`, …) run on them. Only the lobby stops offering them.
- **The legacy page stays.** `pacman-scroll-maze.html` and `pac-rooms.js` are out of scope.
- **Solo play stays in code** for the tests. The owner already took it off the menu on 2026-11-28.
