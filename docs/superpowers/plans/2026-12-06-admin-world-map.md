# Admin World Map Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The admin page shows the whole world map without fog; a click on a taken or busy square opens the existing whole-maze live watch with a data card beside it.

**Architecture:** The relay builds one admin map message (`server/admin/admin-map.cjs`, AdminMap) and AdminFeed pushes it to listening admin sockets (after login, every `ADMIN_LIST_MS`, and when MapKnowledge pushes every map). The page reuses `src/app/worldmap/{model,view}.js` for drawing; a pure module (`src/app/admin/square-card.js`) turns the message, the maze facts and the watched view into card rows; `src/app/admin/card-view.js` fills the card from `admin.html` templates.

**Tech Stack:** Node `.cjs` relay, browser ES modules, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-06-admin-world-map-design.md`

## Global Constraints

- Never a CID or the admin password in a message to the page, the log, code or test output; the owner is its label only.
- `whose` for the admin: "foreign" for every taken square, "empty" for a free one; no "mine", no fog.
- Texts in `src/lang/en/admin.js`; markup in `admin.html` `<template>`s; numbers in config (reuse `WORLDMAP_CELL_PX`, `WORLDMAP_PULSE_MS`).
- Files under 300 lines; dispatch tables, no nested ifs; never edit `pacman-core.js`; unit tests only.
- The rooms list, numbers, relay and map-card sections stay as they are.

## Review Focus

- A taken square whose room is not in the relay's room list: the click shows the card with a "no live room" note, no crash.
- A square on the map clicked while another watch runs: the old watch closes first (same path as a rooms-row click).
- A map message before the maps are loaded, or an empty grid: the map draws nothing and nothing throws.
- An admin socket that is not logged in or is inside a room never gets the map (same rule as the rooms list).
- A free square with players in a room (busy, no owner): clickable, card says "free".

---

### Task 1: Relay — AdminMap and its pushes

**Files:**
- Create: `server/admin/admin-map.cjs`
- Create: `server/compose/admin-side.cjs` (AdminFeed + AdminMap construction moved out of `net-server.js`, which is over 300 lines)
- Modify: `server/admin/admin-feed.cjs` (optional `map` dep; `adminSend` sends the map too; the timer too; `sendMapAll()`)
- Modify: `server/world/map-knowledge.cjs` (`onPushAll(fn)` observer, called at the end of `pushAll`)
- Modify: `net-server.js` (use `buildAdminSide`)
- Test: `test-b0/admin-map.test.mjs`, `test-b0/admin-feed.test.mjs`, `test-b0/map-knowledge.test.mjs`

**Interfaces:**
- Produces: `new AdminMap({ homes, records, knowledge, registry, live })`, `.message()` -> `{t:"adminMap", squares:[{x, y, whose, label, home, tempo, code, form, busy, fee, attackers, ownedAt, ghosts}]}` (fee/ownedAt/ghosts null when not set; busy = a room at the square's code, awake, with a live seat), `.out()` -> its JSON. No grid -> `squares: []`.
- AdminFeed ctor gains `map = { out: () => null }`; `sendMapAll()`; a null out sends nothing.
- `knowledge.onPushAll(fn)`.

- [ ] Write failing tests: AdminMap lists every grid square; owned square = foreign + label + ownedAt + ghosts, never a cid string anywhere in the JSON; free = empty with null label; busy only for an awake room with a live player; fee only when set. AdminFeed: after login the third message is `adminMap` when a map is given; the timer sends it; `sendMapAll` reaches listening admins only. MapKnowledge: `onPushAll` listener runs on `pushAll`.
- [ ] Run them, see them fail.
- [ ] Implement; build in `buildAdminSide({...})` which also subscribes `sendNames` and `knowledge.onPushAll(() => adminFeed.sendMapAll())`.
- [ ] Run `admin-map`, `admin-feed`, `map-knowledge`, `admin-relay` tests: pass.
- [ ] Commit.

### Task 2: Page — square-card model and socket message

**Files:**
- Create: `src/app/admin/square-card.js` (pure)
- Modify: `src/adapters/net-relay/admin-socket.js` (`adminMap` -> `o.onMap(m)`, optional)
- Modify: `src/app/admin/maps.js` (`mapFacts` also returns `ghosts: w.ghosts.length`; `factRows` unchanged)
- Modify: `src/lang/en/admin.js`
- Test: `test-b0/admin-square-card.test.mjs`, `test-b0/admin-model.test.mjs` (openAdmin adminMap)

**Interfaces:**
- `adminMapModel(msg, watched)` -> mapModel result; `attacked` = busy (the pulsing frame), `viewing` = the watched code.
- `squareAction(sq)` -> `"watch"` when `sq.whose === "foreign" || sq.busy`, else `"none"`.
- `squareOf(msg, code)` -> the square with that code or null.
- `squareRows(sq)` / `mazeRows(facts, ghosts)` / `liveRows(v, names, state)` -> `[{key, value, params?}]` rows (key = text key).

- [ ] Failing tests (rows keys/values for a taken and a free square, fee row only when set, owned-at as `YYYY-MM-DD HH:MM` UTC; live rows: state, dots left, one row per hero with name, points, status alive/caught/done; busy -> attacked frame; action table).
- [ ] Implement; run tests; commit.

### Task 3: Page — map, card and click wiring

**Files:**
- Create: `src/app/admin/card-view.js` (the card's DOM: three tbody groups from `admSquareTpl`, rows from `admFactTpl`; skips rewriting when the rows did not change)
- Create: `src/app/admin/world-map.js` (controller: `onMap(msg)`, `pick(px, py)`, `redraw(watched)`; uses `createWorldMapView` with `admin.html`'s `#tpl-worldmap`)
- Modify: `admin.html` (section `#world` above `#rooms` with legend; `tpl-worldmap`; `admSquareTpl`; `#watch` holds a flex box: canvas + `#squareCard`, wrapping below on narrow screens)
- Modify: `src/app/admin/main.js` (wire onMap, a square click -> `cmd.watch({code})` or the card with a "no live room" note; card facts at watch open; live rows from `hud.update`)
- Test: `test-b0/admin-world-map.test.mjs` (controller with a fake view)

- [ ] Failing test: pick on a foreign/busy cell calls onPick(code); on an empty, not busy cell nothing; onMap renders the admin model with the watched code as viewing.
- [ ] Implement; run all `admin-*`, `worldmap*` tests; commit.
