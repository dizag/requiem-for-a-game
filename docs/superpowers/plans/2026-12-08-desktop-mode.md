# Desktop Mode Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A second view of the game page for computers: compass arrow control, a north-up maze that fits the screen, hotkeys, and the buttons/panels in a right-hand column. The mobile view stays unchanged.

**Architecture:** One page, two views (`body[data-view]`). A small MVC in `src/app/view-mode/` decides the view and swaps the whole input set (mobile keys + touch ↔ desktop keys) and the renderer's camera mode. The fit/follow math is a pure function in the render adapter. The only behaviour fix outside the new code is `dir()` in `src/app/loop-input.js`, which must make the hero's want equal the pressed direction.

**Tech Stack:** Vanilla ES modules, Canvas 2D, CSS grid and container queries, `node:test` unit tests in `test-b0/`.

**Spec:** `docs/superpowers/specs/2026-12-08-desktop-mode-design.md`

## Global Constraints

- Never touch `src/core/` or `pacman-core.js`. Never change the relay or the wire codes (units.js INTENT: none 0, left 1, right 2, back 3, use 4, next 5).
- The mobile view must not change: same key map, same touch, canvas 460×640, the same CSS. New CSS rules only go under `body[data-view="desktop"]`.
- No HTML built in JS. New markup goes in `index.html` as elements or `<template>`. Existing nodes may be moved with `moveBefore` when it exists, otherwise `append`.
- Numbers go in `src/config/config.json`. Player texts are English, in `src/lang/en/*.js`, read through `t()`.
- Use dispatch tables instead of nested ifs. Keep files small and single-purpose (SOLID).
- Detect a computer with `matchMedia("(hover: hover) and (pointer: fine)")`. Remember the choice in localStorage key `pac.view` (values `"desktop"` / `"mobile"`). The default is mobile.
- Directions: 0 = N, 1 = E, 2 = S, 3 = W (units.js DIRS).
- Desktop targets are at least 24 px. No CSS `order`. The side column uses `overflow: auto; overscroll-behavior: contain`, with height `100dvh`.
- Tests are unit tests only, run one file at a time: `node --test test-b0/<file>.test.mjs`.
- Commits: `git add <files>` only, never `-A`. Each message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never restart the server (`deploy/dev-up.sh`) without the owner's yes.

## Review Focus

1. **Fast arrow presses on the net.** The hero's `want` only changes when the tick comes back. Pressing → then ↓ quickly computes from a stale want. `dirCodes` must take the *pending* want (the last direction sent) as well as the hero's want. Test in Task 1: "two presses before the tick still end on the second press".
2. **Switching view in a running game.** The old input set must be disposed, so no key works twice (a double move). Test in Task 7: "after toggling twice, one ArrowUp emits exactly one dir".
3. **A saved `pac.view = "desktop"` on a touch-only device.** It must be ignored (mobile) and the toggle hidden. Test in Task 7 (model).
4. **Esc while typing in a text field** (nick, fee input). It must do nothing. Test in Task 5.
5. **A maze that fits on one axis only** (wide but short). The view follows on the axis that does not fit and is centred on the other. Test in Task 3.

---

### Task 1: `dir()` reaches the pressed direction over the net

**Files:**
- Create: `src/app/dir-codes.js`
- Modify: `src/app/loop-input.js:28-35` (`dir`)
- Test: `test-b0/dir-codes.test.mjs`

**Interfaces:**
- Produces: `dirCodes({ h, want }, d) -> number[]`. `h` is the heading, `want` is the queued direction (pending), `d` is the pressed direction; all are 0..3. It returns the wire codes to send, in order. The core's rules: code 1/2 turn `want` by ∓1, and code 3 sets `want = (h + 2) % 4`.
  - `d === want` gives `[]`.
  - `d === (h + 2) % 4` gives `[3]`.
  - Otherwise `rel = (d - want + 4) % 4`, and: rel 1 gives `[2]`, rel 3 gives `[1]`, rel 2 gives `[2, 2]`.
- `loop-input.js` keeps `S.netWant` (the want after the codes already sent, or null). `dir()` calls `dirCodes({ h: hero.h, want: S.netWant ?? hero.want }, d)`, sends each code, and sets `S.netWant = d`. `S.netWant` is reset to null on every tick that applies my seat's codes, or when `hero.want === S.netWant`. The builder picks whichever is simpler in loop-net.js.

- [ ] **Step 1: Write the failing test.** Loop over every `h, want, d` in 0..3. Apply the returned codes with the core's rules (a local copy in the test: 1 → want-1, 2 → want+1, 3 → want = h+2). Assert `want === d`. Also add:
  - `dirCodes({h:0,want:1}, 3)` deep-equals `[2,2]`. Pressing W while heading N with E queued is not a U-turn; this is the spec's bug case.
  - `dirCodes({h:0,want:0}, 2)` deep-equals `[3]`.
  - `dirCodes({h:1,want:1}, 1)` deep-equals `[]`.
  - "two presses before the tick still end on the second press": with h=0, press E then S, feeding the first result's want into the second; the final want is 2.
- [ ] **Step 2: Run it and see it fail.** Run `node --test test-b0/dir-codes.test.mjs`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement `dirCodes` and use it in `dir()`.** Solo (`!net`) stays `S.wantQ.push(...)` as now.
- [ ] **Step 4: Run it and see it pass.** Also run `node --test test-b0/core-intents.test.mjs` and `node --test test-b0/keys-turn-repeat.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit.** Message: `fix(input): dir() ends on the pressed direction (no false U-turn)`.

### Task 2: Config — desktop numbers and the new hotkeys

**Files:**
- Modify: `src/config/config.json:42` (`keys`), and add `desktop`
- Modify: `src/config/keys.js`
- Test: `test-b0/keys-alert.test.mjs` (extend)

**Interfaces:**
- Produces: in config.json, `"keys": { "alertJump": "f", "map": "m", "command": "c", "log": "l" }` and `"desktop": { "cellMin": 12, "cellMax": 32, "edgeCells": 4 }`.
- `keys.js` exports `KEYS` with the new names, plus `DESKTOP_TAKEN`: the frozen list `["arrowup","arrowdown","arrowleft","arrowright","w","a","s","d"," ","e","enter","r","escape", KEYS.map, KEYS.command, KEYS.log]`.
- `resolveAlertKey(want, taken, warn)` keeps its signature. Callers that build the desktop map pass `DESKTOP_TAKEN` as `taken`.
- Also export `DESKTOP` (the `desktop` block) from the module that already reads config numbers. Use that module's pattern.

- [ ] **Step 1: Write the failing test.** Assert:
  - `resolveAlertKey("m", DESKTOP_TAKEN, w)` returns `"f"`, and `warn` was called.
  - `resolveAlertKey("f", DESKTOP_TAKEN)` returns `"f"`.
  - `KEYS.map === "m"`, `KEYS.command === "c"`, `KEYS.log === "l"`.
- [ ] **Step 2: Run it.** Run `node --test test-b0/keys-alert.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Add the config entries and the exports.
- [ ] **Step 4: Run it again.** Expected: PASS, with the old cases still green.
- [ ] **Step 5: Commit.** Message: `feat(config): desktop numbers and map/command/log hotkeys`.

### Task 3: Fit-and-follow camera math (pure)

**Files:**
- Create: `src/adapters/render-canvas2d/camera-fit.js`
- Test: `test-b0/camera-fit.test.mjs`

**Interfaces:**
- Produces: `fitCamera({ areaW, areaH, cols, rows, cellMin, cellMax, edge }, hero, prev) -> { cell, ox, oy, whole }`. Screen x of world x is `ox + x * cell`, and the same for y.
  - `cell = clamp(floor(min(areaW/cols, areaH/rows)), cellMin, cellMax)`.
  - Per axis: if `cols*cell <= areaW` the maze is centred (`ox = (areaW - cols*cell)/2`). Otherwise `ox` follows the hero:
    - It keeps `prev.ox` while the hero stays more than `edge` cells inside the view.
    - Otherwise it shifts just enough.
    - It is clamped to `[areaW - cols*cell, 0]`.
  - `whole` is true when both axes fit.
  - `prev` may be null; then the view is centred on the hero and clamped.

- [ ] **Step 1: Write the failing tests.**
  - "fits: whole and centred": area 800×600, maze 28×31, cellMin 12, cellMax 32 → `cell 19`, `whole true`, `ox (800-532)/2`, `oy (600-589)/2`.
  - "cellMax clamp": a huge area gives `cell 32`.
  - "cellMin clamp, too big: follows": area 400×300, maze 50×70 → `cell 12`, `whole false`.
  - "dead zone: a hero inside the inner box keeps prev": the same `ox`/`oy` as `prev`.
  - "hero near the edge shifts the view just enough".
  - "never past the maze edge": the hero at 0,0 gives `ox 0, oy 0`. The hero at cols-1, rows-1 gives `ox areaW - cols*cell`.
  - "one axis fits" (Review Focus 5): area 1000×300, maze 28×31 with cellMin 12. The x axis is centred, and y follows and is clamped.
- [ ] **Step 2: Run them.** Run `node --test test-b0/camera-fit.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** No DOM, no imports beyond nothing.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(render): fit-and-follow camera math for desktop`.

### Task 4: Renderer camera mode `fixed-north`

**Files:**
- Modify: `src/adapters/render-canvas2d/render.js` (`frame`, `drawBase` window, hero drawing, `anchor`/`toScreen`, overlay texts)
- Modify: `src/app/loop-frame.js:82` (skip `easeCam` in fixed-north)
- Modify: `src/lang/en/game.js`
- Test: `test-b0/render-camera-mode.test.mjs`

**Interfaces:**
- Consumes: `fitCamera` (Task 3) and `DESKTOP` (Task 2).
- Produces: renderer methods `setCamera(mode)` and `camera()`, where mode is `"follow-rotate" | "fixed-north"` and the default is `"follow-rotate"`. The renderer object keeps `{ mount, frame, dispose, toScreen }` and adds these two.
- In `fixed-north`, `frame()` does the following:
  - Uses angle 0 and calls `fitCamera` with the surface size (in CSS px × devicePixelRatio is done by the caller's canvas size, see Task 7).
  - Draws the cells of the visible window, not `R` around the hero.
  - Draws heroes rotated by their heading. Mine too, no `-PI/2` override.
  - Draws ghosts only when `g.see.maze`.
  - Skips the minimap when `whole`.
  - Takes the overlay texts from `t()`: `"queue.compass"` → `"QUEUED: {dir}"` and `"wall.compass"` → `"WALL — PRESS AN ARROW"`, with `"dir.0".."dir.3"` = `"NORTH" "EAST" "SOUTH" "WEST"`.
- In `fixed-north`, `toScreen(v, wx, wy)` returns `[ox + wx*cell, oy + wy*cell]`, the last frame's fit. app-hooks.js `screenOf` must keep working.
- `loop-frame.js` reads `render.camera && render.camera() === "fixed-north"` and skips `easeCam` then. `S.camA` is left as it is.

- [ ] **Step 1: Write the failing test.** Make a renderer with a fake canvas (a stub 2D context that records calls, the same as other render tests). Assert:
  - `camera()` defaults to `"follow-rotate"`.
  - After `setCamera("fixed-north")` and one `frame(v)` with a 28×31 view on an 800×600 surface, `toScreen(v, 0, 0)` deep-equals `[134, 5.5]` (from Task 3's numbers), and `toScreen` does not depend on `v.camera.angle`.
  - `setCamera("bogus")` keeps the old mode.
  - Follow-rotate `toScreen` is unchanged: the same output as before for one fixed view. Record it from the current code first.
- [ ] **Step 2: Run it.** Run `node --test test-b0/render-camera-mode.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Put the mode switch in one table `{ "follow-rotate": …, "fixed-north": … }` of `{ window, place, heroAngle }`, not ifs spread through `frame()`. Add the lang keys.
- [ ] **Step 4: Run it, plus `node --test test-b0/lang.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(render): fixed-north camera mode`.

### Task 5: Desktop key map

**Files:**
- Create: `src/adapters/input-keys/keys-desktop.js`
- Test: `test-b0/keys-desktop.test.mjs`

**Interfaces:**
- Consumes: `KEYS`, `DESKTOP_TAKEN` and `resolveAlertKey` (Task 2).
- Produces: `createDesktopKeys(target, opts) -> { onIntent(f), dispose() }`, the same Input port as `createKeys`.
  - `opts` has:
    - `enabled()`
    - `watching()`: true when I have no hero
    - `onAlertJump`, `onMap`, `onCommand`, `onLog`, `onEscape`
    - `alertKey`, `warn`
  - Table:
    - Arrow and WASD keys → `{k:"dir", d}`, with ↑/W 0, →/D 1, ↓/S 2, ←/A 3. While `watching()`: ← / A → `{k:"turn", s:-1}`, → / D → `{k:"turn", s:1}`, and ↑/↓/W/S emit nothing.
    - Space → `use`, E → `next`, Enter/R → `start` (repeat allowed).
    - M/C/L/F/Escape → the matching callback.
  - Repeats are ignored except Enter/R. Text fields are ignored. Ctrl/Meta/Alt combos are ignored and not prevented.

- [ ] **Step 1: Write the failing tests.** Use the `fakeWin`/`ev` helpers as in `keys-turn-repeat.test.mjs`.
  - `"ArrowUp" → {k:"dir", d:0}`, and so on for all 8 direction keys.
  - A held ArrowUp (one real press and 10 repeats) gives 1 intent.
  - While watching, `ArrowLeft` gives `{k:"turn", s:-1}` and `ArrowUp` gives nothing.
  - `m`, `c`, `l`, `f` and `Escape` each call their callback once.
  - With `target.tagName "INPUT"`, Escape and ArrowUp do nothing (Review Focus 4).
  - `ctrlKey: true` with `"l"` gives no callback, and `preventDefault` is not called.
  - `dispose()` stops all output.
- [ ] **Step 2: Run them.** Run `node --test test-b0/keys-desktop.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use two frozen tables (`PLAY`, `WATCH`) plus the callbacks table, built like `callsFor` in keys.js.
- [ ] **Step 4: Run them again.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(input): desktop key map (compass arrows, hotkeys)`.

### Task 6: Exit confirm dialog and the Esc chain

**Files:**
- Modify: `index.html` (add `<template id="exitConfirmTpl">`: a `<dialog>` with a text node and two buttons, `data-act="yes"` / `data-act="no"`)
- Create: `src/app/view-mode/exit-confirm.js`
- Create: `src/app/view-mode/esc-chain.js`
- Modify: `src/lang/en/game.js` (`exit.ask` "Leave the game?", `exit.yes` "LEAVE", `exit.no` "STAY")
- Test: `test-b0/esc-chain.test.mjs`

**Interfaces:**
- Produces:
  - `createExitConfirm({ doc, tpl, t, onYes }) -> { ask(), isOpen(), close() }`. It clones the template once, uses `showModal()`, and Esc/no closes the dialog.
  - `escChain(closers, ask) -> () => void`, where `closers` is an ordered array of `{ isOpen(), close() }`, topmost first. The returned function closes the first open closer, or calls `ask()` when none is open.
- In main.js (Task 7 wires it), the closers in order are: the exit dialog itself, shop, portal pay, mission window, COMMAND panel, world map. Each one uses its existing `isOpen`/`close` (or open/toggle) methods. Where a panel lacks `isOpen`, add a one-line getter in its wiring, not new logic.

- [ ] **Step 1: Write the failing test** for `escChain`:
  - With two closers, the second open: one call closes the second and `ask` is not called.
  - None open: `ask` is called once.
  - Both open: only the first is closed.
- [ ] **Step 2: Run it.** Run `node --test test-b0/esc-chain.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement both files and the template.**
- [ ] **Step 4: Run it again.** Expected: PASS.
- [ ] **Step 5: Commit.** Message: `feat(app): Esc closes the top panel, then asks to leave`.

### Task 7: View mode (MVC) and wiring in main.js

**Files:**
- Create: `src/app/view-mode/model.js`, `src/app/view-mode/controller.js`, `src/app/view-mode/view.js`
- Modify: `index.html`. Add `<button id="viewToggle" type="button" class="small" hidden>` in the lobby and in the game's button row next to `#mapBtn`. The builder picks the lobby spot.
- Modify: `src/app/main.js:175-177` (inputs), `:126` (render), `:281` (`inputs: () => [...]`), `:299` (EXIT click)
- Modify: `src/lang/en/game.js` (`view.desktop` "DESKTOP VIEW", `view.mobile` "MOBILE VIEW", and the key hints `hint.map` "[M]", `hint.command` "[C]", `hint.log` "[L]")
- Test: `test-b0/view-mode.test.mjs`

**Interfaces:**
- Consumes: Tasks 4, 5 and 6.
- Produces:
  - `class ViewModel { constructor({ hasMouse: boolean, store: {getItem,setItem} }); view(): "mobile"|"desktop"; canToggle(): boolean; toggle(): string }`.
    - Without a mouse it is always `"mobile"`, `canToggle()` is false, and `toggle()` is a no-op.
    - It reads `pac.view` once, and `toggle()` saves.
  - `createViewMode({ model, body, sets, render, view, media })`:
    - `sets = { mobile: () => [inputs], desktop: () => [inputs] }` are factories. The old set is disposed before the new one is built.
    - `apply()` sets `body.dataset.view`, calls `render.setCamera(view === "desktop" ? "fixed-north" : "follow-rotate")`, and resizes the canvas. In desktop, the canvas is sized to its box × `devicePixelRatio` through a `ResizeObserver`. In mobile it goes back to 460×640.
    - It listens to `media` change. If the mouse goes away while in desktop, it goes back to mobile.
    - It returns `{ inputs(): Input[], dispose() }`.
  - `main.js` `inputs: () => [...viewMode.inputs(), command.target.mainInput, hud]`.
    - The mobile set is `[createKeys(...), createTouch(...)]`, as now.
    - The desktop set is `[createDesktopKeys(window, {...})]`, wired with `onMap` = click `#mapBtn`, `onCommand` = the COMMAND toggle when it is shown, `onLog` = click `#eventLogBtn`, and `onEscape` = the Task 6 chain.
  - In desktop view the EXIT button calls `exitConfirm.ask()`. In mobile it calls `exitRoom()` as now.
  - `view.js` paints the toggle label from `t()` and hides it when `!canToggle()`. Buttons with hotkeys get `data-key` from the hint texts; CSS (Task 8) shows it in desktop view only.
- If the loop reads `inputs()` only once, the controller must tell the loop to re-subscribe. Use the loop's existing input hook. If there is none, add `L.setInputs()` in `src/app/loop-input.js`, the app layer, not core.

- [ ] **Step 1: Write the failing tests** (model and controller with fakes):
  - No mouse with a stored `"desktop"` → `"mobile"`, `canToggle false` (Review Focus 3).
  - Mouse and nothing stored → `"mobile"`.
  - `toggle()` → `"desktop"`, and the store got `pac.view = "desktop"`.
  - Mouse with a stored `"desktop"` → `"desktop"`.
  - Controller: toggling twice disposes each old set once, and in the end one fake ArrowUp gives exactly one `dir` (Review Focus 2).
  - `body.dataset.view` follows the view, and `render.setCamera` got the matching mode.
  - A media change to no-mouse while in desktop → mobile.
- [ ] **Step 2: Run them.** Run `node --test test-b0/view-mode.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the three files and wire main.js.**
- [ ] **Step 4: Run them.** Also run `node --test test-b0/keys-turn-repeat.test.mjs` and `node --test test-b0/app-smoke.test.mjs`. app-smoke's "solo loop … golden hashes" was failing before this work; no new failures are allowed. Expected: PASS apart from that known one.
- [ ] **Step 5: Commit.** Message: `feat(app): view mode — mobile/desktop switch with input and camera swap`.

### Task 8: Desktop layout CSS

**Files:**
- Modify: `index.html` `<style>` (rules only under `body[data-view="desktop"]`)
- Test: `test-b0/desktop-css.test.mjs` (a text check of index.html)

**Interfaces:**
- Layout:
  - `body[data-view="desktop"] .wrap`: `display:grid; grid-template-areas:"game side"; grid-template-columns:1fr minmax(18rem,24rem); height:100dvh`.
  - `#stage` goes in `game`. Every other child of `.wrap` stacks in `side`, as a flex column with `overflow:auto; overscroll-behavior:contain; container-type:inline-size`.
  - The turn row (`#bl`, `#br`) has `display:none`; `#bu` stays hidden too (Space does it).
  - Buttons have `min-block-size:24px`. Key hints show via `[data-key]::after { content: " " attr(data-key) }` in desktop only.
  - The event log moves into the side column (`moveBefore`/`append` in the Task 7 controller when switching, and back again). This is the builder's call from the spec. Pick in-column.
- No `order:` anywhere in the new rules. No rule without the `body[data-view="desktop"]` prefix.

- [ ] **Step 1: Write the failing test.** Read index.html and pull out the `<style>` text. Assert:
  - At least one `body[data-view="desktop"] .wrap` rule has `grid-template-areas`.
  - The new block contains no `order:` and contains `100dvh` and `overscroll-behavior`.
  - Every rule added after the marker comment `/* desktop view */` starts with `body[data-view="desktop"]`.
- [ ] **Step 2: Run it.** Run `node --test test-b0/desktop-css.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Write the CSS** under a `/* desktop view */` marker.
- [ ] **Step 4: Run it again.** Expected: PASS. Then check by eye in the in-app browser, on a local static copy only, not the live dev server: both views, switching while in play, and a 1280×720 window.
- [ ] **Step 5: Commit.** Message: `feat(ui): desktop layout — maze left, side column right`.
