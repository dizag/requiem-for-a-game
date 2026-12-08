# Desktop mode — design

Date: 2026-12-08. Status: draft for the owner's approval.

## Intent

The page is built for a phone: the maze turns around the hero, the hero is
steered with TURN LEFT / TURN RIGHT, and every panel and button sits in one
column under the maze. The owner wants a second way to play on a computer:

- the page checks whether it runs on a phone or a computer; on a computer a
  button switches to desktop mode;
- in desktop mode the four arrow keys steer the hero by compass direction
  (↑ = north), not left/right of the hero;
- the maze is fixed with north up and fits the screen; it moves only when it
  does not fit;
- the on-screen turn buttons are gone (the arrows replace them); bombs and
  the other actions get hotkeys;
- buttons and panels sit in a column on the right (the owner's wish, checked
  against the Modern Web Guidance on layout and form factors).

Owner's reference: "Pac-Man Party Royale". Only the general idea is taken
(fixed north-up maze, direct arrows, side panel). The look stays this game's
own ("Pixel night" theme today); nothing of that game's look is copied.

## Goals

1. One page, two views (approach A, picked by the owner). The mobile view is
   unchanged.
2. Desktop mode: absolute arrow control, north-up maze that fits, side column,
   hotkeys shown on their buttons.
3. Phone and computer players meet in the same room on equal rules: the game
   core, the wire codes and determinism do not change.

## Non-goals

- No new graphics, no 3D, no new theme.
- No change to src/core (pacman-core.js and the core layers are untouched),
  to the relay or to the wire protocol.
- No change to touch controls or to the mobile layout.
- No hotkeys that would need a new wire code (e.g. "pick backpack slot 3":
  the wire has only NEXT; this waits for a later task).

## Anti-goals (a failure even if it works)

- A desktop player who gets different game rules from a phone player.
  (Seeing more of the maze is accepted, see "Sight" below.)
- The mobile view changing or breaking.
- Two copies of the page to keep in step.
- HTML built in JS; numbers or player texts written in code.

## Approaches (owner picked A)

- **A. One page, two views (picked).** A switch on the page (`data-view`)
  changes the layout by CSS and swaps the input and camera adapters. All
  later features land in both views at once. Cost: care that the CSS of one
  view does not leak into the other.
- B. A separate desktop page. Quick to start, but every new button and panel
  would have to be added twice and the pages would drift apart.
- C. Only the new controls, panels stay under the maze. Fastest, but does
  not give the right-side column the owner asked for; only a first step.

## How it works

### 1. Detecting a computer and the switch

- "Computer" = the main pointer is a mouse:
  `matchMedia("(hover: hover) and (pointer: fine)")`. Screen width is not
  used (a big tablet stays a phone). The guidance says so: media queries
  for the input device, container queries for component layout.
- On a computer a toggle button shows ("DESKTOP VIEW" / "MOBILE VIEW") in
  the lobby and in the game. Without a mouse the button is hidden and the
  view is always mobile.
- Default is the mobile view (the owner: "a button to switch"). The choice
  is remembered in localStorage (`pac.view`; browser storage is allowed for
  this). A saved "desktop" on a device without a mouse is ignored.
- Switching works at any time, in a running game too, without reload and
  without leaving the room.

### 2. Controls (input adapter)

- A new keyboard map for desktop mode, beside the current one in
  src/adapters/input-keys/ (same table style, dispatch table, no nested ifs).
- Arrows and W A S D emit the existing `dir` intent with the compass
  direction (0 = N, 1 = E, 2 = S, 3 = W, as units.js DIRS).
  src/app/loop-input.js `dir()` already turns a direction into the wire's
  relative codes (left / right / back) against the hero's queued want.
- **Known gap to fix in `dir()` (app layer, not core):** code 3 "back" sets
  want = reverse of the *heading*, not of the *want*. With heading N and a
  queued turn to E, pressing W gives `rel = 2` → back → want S (wrong). The
  rule the tests pin: *after an arrow press, the hero's want is the pressed
  direction* (or nothing happens if that is already the want). How to reach
  it (e.g. "back" only when the press is the reverse of the heading,
  otherwise the one turn that gets there from the heading) is the
  builder's call.
- No double tap in desktop mode: the reverse arrow is the U-turn.
- A held arrow does not repeat (same as today).
- While watching (commander, no hero of mine): ← / → keep today's "look"
  (switch the followed hero); ↑ / ↓ do nothing.
- *(my call)* The mobile view keeps exactly today's key map; the new keys
  (W/S as directions, M, C, L, Esc) exist only in desktop mode.
- *(my call)* In desktop mode the swipe/turn input on the canvas
  (createTouch on #cv) is switched off: it steers relative to the hero,
  which makes no sense in a north-up maze. The view switch swaps whole
  input sets, not only the key map.

### 3. Hotkeys

| Key | Action | Today |
|---|---|---|
| Arrows / W A S D | hero direction | new |
| Space | use (bomb) | same |
| E | next backpack item | same |
| Enter / R | start / menu | same |
| F (config `keys.alertJump`) | jump to the attacked maze | same |
| M | world map | new |
| C | COMMAND panel | new |
| L | event log on/off | new |
| Esc | exit game, with a confirm | new |

- Every hotkey also has a visible button, and the button shows its key
  (e.g. "MAP [M]"); the guidance asks that keyboard actions can be found
  and reached by mouse too.
- New keys go in src/config/keys.js / config.json `keys`, like alertJump;
  `resolveAlertKey` must also avoid them.
- Keys typed into text fields stay ignored; Ctrl/Cmd/Alt combos stay the
  browser's.
- *(my call)* Esc first closes the topmost open panel (shop, portal pay,
  mission window, COMMAND, world map); only with nothing open does it ask
  to exit. The exit question is an in-page dialog (a `<template>` in
  index.html, texts in the lang file), not the browser's `confirm()`; the
  EXIT button gets the same question in desktop mode.
- *(my call)* M, C, L are toggles, as the buttons are today: an open
  panel takes its place in the right column, a closed one takes no room.
  C does nothing when the player has no command right (no COMMAND button).

### 4. Camera and drawing (render adapter)

- The renderer gets a camera mode: `follow-rotate` (today) or
  `fixed-north` (desktop).
- In `fixed-north`, the angle is always 0. The cell size is
  `min(areaW / COLS, areaH / ROWS)`, clamped to config `desktop.cellMin` /
  `desktop.cellMax`.
- If the whole maze fits at `cellMin` or larger, it is drawn whole and
  centred; it never moves.
- If it does not fit, the view follows the hero with a dead zone (config
  `desktop.edgeCells`): it moves only when the hero comes closer than that
  to the edge of the view, and never shows past the maze's edges.
- **Sight (owner's decision, 2026-12-08: "the whole maze").** A desktop
  player sees the whole maze, not only the ~14 cells a phone shows around
  the hero. The owner accepts this extra sight. Each ghost is still drawn
  only when the View allows it in the maze (`see.maze`), so a ghost hidden
  by the rules stays hidden; no core change.
- Heroes are drawn facing their heading (today my hero is always drawn
  "up", because the maze turns).
- The minimap (miniCv) is hidden when the whole maze is on screen.
- The canvas fills its grid area (resize on box change, with
  devicePixelRatio for sharpness). In the mobile view the canvas stays
  460×640 as now.
- The camera angle easing in loop-frame.js is skipped in `fixed-north`
  (the core's camTarget is left alone, only not used).

### 5. Layout (CSS only; HTML stays in index.html)

```
┌───────────────────────────────────┬──────────────────┐
│                                   │ hearts · pack     │
│          maze                     │ world map   [M]   │
│   (north up, fits the screen)     │ COMMAND     [C]   │
│                                   │ log         [L]   │
│                                   │ shop · fee · tempo│
│                                   │ map / back / exit │
└───────────────────────────────────┴──────────────────┘
```

- `body[data-view="desktop"] .wrap` becomes a grid: `"game side"`,
  columns `1fr minmax(18rem, 24rem)`, full height (`100dvh`).
- The side column is one flex column that scrolls on its own
  (`overflow: auto; overscroll-behavior: contain`) when it is too long; the
  maze never scrolls with it.
- The turn buttons row (#bl #bu #br) is hidden in desktop mode; Space does
  ★.
- Visual order follows DOM order (no CSS `order`) so Tab goes the way the
  eye does. Where an element must sit elsewhere (e.g. the event log, now
  inside the canvas box), the builder may move the existing node with
  `moveBefore`/`append` on switch. No new HTML in JS.
- Desktop controls use the 24 px minimum target size; touch keeps 44 px.
- Panels inside the column use container queries, not viewport media
  queries.
- The mobile view's CSS is not changed (rules only under
  `[data-view="desktop"]`).
- *(my call)* The lobby and the menu keep their look in both views; only
  the toggle button shows there. Desktop layout = the game screen.
- *(my call)* Canvas texts that speak of turns ("QUEUED: RIGHT",
  "2×TAP = BACK") get compass wording in desktop mode, from the lang file.

### 6. Where the code lives

- `src/app/view-mode/`: the model (mouse present? saved choice? current
  view), the controller (toggle, apply to `<body>`, swap the input map and
  camera mode), the view (the button). MVC, small files.
- `src/adapters/input-keys/`: the desktop key map.
- `src/adapters/render-canvas2d/`: the camera mode and the fit math (fit
  math as a pure function with unit tests).
- `src/app/loop-input.js`: the `dir()` fix.
- Numbers in src/config (config.json `desktop`, `keys`); texts in the
  English lang file (toggle labels, key hints, the exit confirm).

## Tests (unit only, one file at a time)

- Fit math: maze fits → whole and centred; does not fit → follows, dead
  zone, clamped at edges; cellMin / cellMax clamps.
- `dir()`: every (heading, want, pressed) case ends with want = pressed;
  reverse of the heading = one U-turn; same as want = no code.
- Desktop key map: arrows/WASD → `dir`, hotkeys → their calls, repeats
  ignored, text fields ignored, modifier combos ignored.
- View mode model: no mouse → always mobile; saved choice honoured only
  with a mouse; toggle flips and saves.
- Mobile view untouched: existing unit tests stay green.

## Left to the builder

- How `dir()` reaches the pressed direction over the wire (codes per tick).
- Exact place of the toggle button in the lobby.
- Whether the event log moves to the side column or stays over the maze.
- The config defaults for `cellMin`, `cellMax`, `edgeCells`.
