# Admin world map — design (short)

Owner, 2026-12-06. Status: approved in chat; this file is the written form.

## Intent

The admin page shows the same world map the players see, but without fog.
A click on a square opens its whole maze live: every ghost and every player
moving in real time. Beside it (on a wide screen) or below it (on a narrow
one) sits a card with all the data of that maze. Why: the owner wants to
see the whole world and what happens in any maze from one place.

## Goals

- The admin page gets a world map at the top: every square of the world
  grid, each taken square in its owner's colour (the players' tint rules),
  a square with a game in play marked as busy.
- A click on a taken square or a busy square opens the whole-maze live
  watch (the admin watch that already exists: `src/app/admin/main.js`
  openWatch, `createWholeMap`). A free, empty square does nothing.
- A data card goes next to the live maze, with three groups:
  - **The square:** x, y; room code; owner label (never a CID) and when
    owned; map form; tempo percent; entry fee if set; attackers now.
  - **The maze:** size, towers, portals, dots, energizers, hero seats (the
    existing `mapFacts`), ghost count.
  - **Live, while watching:** the players inside and each one's points
    and lives; dots left; asleep or in play.

## Non-goals

- No admin actions on a square (no taking, freeing or clearing): watching
  only. The world reset stays a separate, not yet approved item.
- No change to the players' map or to what players see.

## Anti-goals

- A CID or the admin password must never reach the page or the log.
- The rooms list, numbers, relay and map-card sections stay as they are.

## Approaches

1. **(Chosen)** The relay sends the logged-in admin socket a full map
   message (same shape as the players' `{t:"map"}`: squares with whose,
   label, home, tempo; no fog; plus each square's code, busy flag, fee,
   attackers, owned-at, ghosts). The admin page draws it with the players'
   map parts (`src/app/worldmap/model.js`, `view.js`, `tint.js`). Reuses
   what exists, and the relay is the only one who knows where squares are.
2. Build the map on the page from the admin rooms list. Dropped: the rooms
   do not know their square, so the relay must change anyway, and empty
   squares would be missing.

## Decided

- The admin map has no fog: every grid square is shown.
- `whose` for the admin is "foreign" for every taken square (the owner's
  tint) and "empty" for a free one; the admin has no "mine".
- The map is sent right after login and again whenever an owner changes
  or the list period ticks (`ADMIN_LIST_MS`), like the rooms list.
- Texts go in `src/lang/en/admin.js`; markup in `admin.html` templates;
  numbers in config. Files stay under 300 lines; dispatch tables, no
  nested ifs; unit tests only.

## Left to the builder

- The exact layout of the card (table rows like the map cards).
- Where the live numbers are read from the watched world (the page already
  holds it in the watch loop).
- How busy is shown on the map (reuse the players' pulse if it fits).
