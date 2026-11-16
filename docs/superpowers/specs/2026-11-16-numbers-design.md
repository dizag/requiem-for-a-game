# Game numbers in one file — short design

Date: 2026-11-16. Size: small change. Approved by the owner in chat ("Yes, go ahead")
after the short design below was shown.

## Why
The owner balances the game by changing numbers (siege needs 75% of dots, dots come
back after 400 ticks, …). Today those numbers are constants inside the code of each
part (src/core/sim.js, src/core/rules/base-rules.js, src/plugins/siege/index.js). The
owner wants them in one file with default values, easy to change. Later an admin page
will change them per game and watch the whole map and every maze — this change must
leave the door open for that page, not build it.

## Goals
- One file, `src/config/numbers.js`, holds every game-balance number with its default,
  a one-line plain comment, a unit, and a min/max range.
- The code reads the numbers from there; no balance number stays hard-coded elsewhere.
- One game (one world) can run with different numbers: `worldOpts.numbers` carries only
  the numbers that differ from the defaults. The relay already carries worldOpts to
  every player, to late joiners and in snapshots (net §6.8), so everyone computes with
  the same numbers.
- With no `worldOpts.numbers` the game behaves exactly as today: every golden hash,
  every gate (node --test test-b0/, checkall known reds only, test-siege.py,
  test-b0-owned.py) unchanged.

## Non-goals
- No admin page, no live change mid-game (a change applies from the next world).
- Network/protocol limits (X_HORIZON, CMD_MAX, SNAP_MAX, PROTO, HOLD_MS, relay timers),
  screen pixels (CELL, PICK_R, DRAG_PX), tick length (TICK_MS, SUB_MS), SCALE and
  structural sizes that shape saved state (SIEGE_SEATS, TOWERS, GHOSTS_MAX, map size
  defaults) stay in code: they are not balance, and changing them breaks the wire or
  saved worlds.

## Anti-goals
- A per-world override that one player has and another doesn't (desync). Overrides live
  only in worldOpts, never on the client's disk (no localStorage/cookies).
- A changed golden hash for a default game.

## Approaches
1. **Chosen: a JS module of defaults + per-world overrides in worldOpts.numbers.**
   The pure core imports the defaults (works in Node and the browser with no fetch);
   createWorld merges overrides after checking each key is known and in range
   (unknown key or out of range = invalid worldOpts, the existing refusal). The relay
   (CommonJS) requires the same module for the numbers it uses itself.
2. A JSON file fetched by the page and read by the relay: no comments in JSON, and the
   pure core would need an async load — rejected.
3. Numbers only on the relay, sent at join: the default world (and every Node test)
   would depend on the relay — rejected.

## The numbers (first set)
From sim.js: KILL_MC, GSPD, GSPD_FRT, RESPAWN_MS, HPOW, RECHARGE_TICKS, COOLDOWN_TICKS,
CHASE_MC, SCT_PERIOD, SCT_WINDOW (and any other balance constant the implementer finds
there, listed in the report). From base-rules.js: POW_MS, POW_SHORT_MS. From siege:
NEED_PCT, DOT_BACK, TOWER_BACK, ATTACK_COOL, SHIELD_TICKS, AWAY_TICKS. Existing world
options that already override some of these (coolTicks, respawnMs, sctPeriod,
sctWindow) keep working and keep winning over `numbers` — no current caller changes.

## Left to the builder
How each module receives the merged numbers (world field vs. argument), as long as the
core stays pure and a world's numbers survive serialize/restore through worldOpts.
Whether the relay's own cooldown (refused.cool) follows a room's override: in this
change it uses the default; per-room relay numbers come with the admin page.
