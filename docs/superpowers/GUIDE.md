# GUIDE — passing the work on to a clean session (14 Nov 2026)

> **For the new session:** read this file in full first, then the files in §3 in the order given. After that, continue from §7 "Next step". Don't repeat what has already been decided.

---

## 1. Who you are working with and how to talk

- The owner writes in Bulgarian. Answer in **plain Bulgarian, with no jargon**: the result first, then just enough explanation. Avoid words like "commit / worktree / hash / gate" in what the owner reads. Instead say "записах", "отделна папка", "проверка", "тестът".
- Play the role of an experienced game developer and designer. Give advice; don't just ask.
- Memory: `~/.claude/projects/-Users-dizag-projects-pacman-scroll-maze/memory/` (MEMORY.md is the index). Never write to `~/.claude-anthropic`.

## 2. Standing rules (the owner's, mandatory)

1. **The new work goes in a separate folder:** `~/projects/pacman-conquest` (a git worktree on branch `conquest-a`).
   - **The old folder `~/projects/pacman-scroll-maze` is not touched** ("I want it clean… don't mix it with the old stuff, because it works").
   - Copy from the old code only what you need, and only into the new folder.
2. **Relay:** the new folder uses its own port, **8776**. Never restart or kill the old relay on **:8766**.
3. **Commits:** local only, on the new folder's branch. **No push and no merge** without an explicit OK.
   - End every commit with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
4. **"Nothing on disk":** identity, seed and ownership are never stored in localStorage or cookies. Identity is the tab's CID; names are kept in memory only.
5. **Never change game code or a test just to make a red check green.** Prove what the expected behaviour is first.
6. **Don't touch** `multiplayer-hotjoin/` or files whose names start with `_` that serve as reference.
7. **Lobby/page strings** are in English. Core messages (`w.msg`) are in Bulgarian.
8. **Work method:** the owner chose "Helper agents" (superpowers:subagent-driven-development).
   - Every task gets its own helper.
   - A review follows each task.
   - Always give subagents an explicit model.

## 3. Documents (read in this order)

| # | File | What it is |
|---|---|---|
| 1 | `game_design_document.md` (root of the old folder) | **The owner's vision** (LABYRINTH EMPIRE). It is the basis; check every plan against it. |
| 2 | `docs/superpowers/specs/2026-11-14-conquest-first-design.md` | **Current design v2:** order of phases A→E+ and the phase A rules (approved: "Да, по този ред"). |
| 3 | `docs/superpowers/plans/2026-11-14-phaseA-conquest.md` | **Phase A plan**, Tasks 0–7 (approved: "Yes, start"). |
| 4 | `.superpowers/sdd/2026-11-14-phaseA-conquest/progress.md` | Phase A ledger: rulings and the pre-flight table. **Moves to the new folder.** |
| 5 | `.superpowers/sdd/2026-11-14-track1-ffa-rules/progress.md` + `task-0-brief.md` | The old plan's ledger. Task 0 lives here. |
| 6 | `docs/superpowers/specs/2026-11-14-shared-maze-3d-ffo-design.md` + `plans/2026-11-14-track1-ffa-rules.md` | The older design (shared maze, FFA). **ON HOLD.** It becomes phase D, to be re-cut later. |

All paths are relative to `~/projects/pacman-scroll-maze`. `docs/` and `game_design_document.md` are **not committed** there and stay that way. They are copied into the new folder and committed only there.

## 4. What we decided (in short)

The owner's decisions (14 Nov):
- **Every player has their own starting maze.**
  - It gives no rights and others can't see it until it is conquered 100%.
  - Once conquered, it becomes the player's and **its ghosts become controllable**.
- **Death depends on the mode.**
  - In conquest it ends the attempt.
  - In the shared game the player comes back after 3 s.
- **The map is a fortress with 4 towers**: the energizers in the corners.
- **Random energizers** have a shorter effect.
- **Bombs and the shield are bonuses**: on random spots plus some fixed spots.
- **The feel:** Pac-Man plus StarCraft (territory, towers, controlled units).

Phase order (approved):

| Phase | What it covers |
|---|---|
| **A** | Conquer your own maze |
| **B** | Bonuses: short random power, bomb, shield |
| **C** | Controllable ghosts (guard / patrol / chase) |
| **D** | Shared game in conquered mazes (the old FFA plan, reworked) |
| **E+** | Map of mazes, transit/toll, clans, 3D, login server (Firebase) |

**Phase A in one paragraph:** the `MY MAZE` button opens a private 1-seat room that is hidden from the list and refuses outsiders. The maze is generated from the tab's starting seed. Winning needs 4 corner towers (8 s power, never respawn) plus all dots, with no death. Random energizers give 4 s of power. When the hero dies the attempt fails: `state="cool"` for 600 ticks (30 s), then a full reset (dots, towers, energizers, ghosts, spawn queue, hero, score 0), then `ready`, and the attempt counter goes up by one. On a win the message is "ЛАБИРИНТЪТ Е ТВОЙ" and the relay records `owner`. Ownership lives only while the tab is open; a reload gives a new maze. This is temporary until login. The classic mode stays **bit-identical**.

## 5. State at the time of writing

- **Branch:** `v9-solo-start`. HEAD is `0f91c86`.
- **Uncommitted work:** the PvP changes (core, net-lockstep, net-server, pac-io/keys/loop/render, test-arena) are still uncommitted.
- **Task 0 is running** in the old folder, with the owner's permission. Agent `a8fac32d2d3827754`, model opus, brief `.superpowers/sdd/2026-11-14-track1-ffa-rules/task-0-brief.md`. It:
  - commits the PvP diff as the baseline;
  - fixes the flaky `_v9-work/probe-reseat.js` (about 1 run in 4 is red: applied-frame divergence at tick 326, before seat 2's revival at 330). Done means 20/20 green, and **the probe's assertion must not be weakened**;
  - gets `zsh _v9-work/checkall.sh` to 21/21.
- **If the agent didn't finish (the session was cut off):**
  - check `git log` and `git status` in the old folder;
  - if nothing is committed, a new agent repeats Task 0 from the same brief.
  - Task 0 is the **only** thing allowed in the old folder.
- After Task 0 has been reviewed (review package plus reviewer), mark it in the old ledger.
- **Update (14 Nov, later): Task 0 is DONE.**
  - Commits: `208604f` (PvP baseline) and `732f833` (reseat fix: the relay zeroes inputs from before the revival, and the joining player applies 0 for itself). `pacman-core.js` was not touched.
  - Results: probe-reseat 20/20, checkall 21/21, test-pvp-kill.py УСПЕХ.
  - The review was dispatched and writes to `.superpowers/sdd/2026-11-14-track1-ffa-rules/task-0-review.md`. If that file is missing, run the review again with `review-package <old plan> 0f91c86 732f833`.
  - Open notes:
    1. A player taking a never-used seat learns its revival tick about one round trip late. This is untested under high lag.
    2. The Playwright setup has changed; see §6.
  - So step 1 of §7 is done except for the review. Cut the new folder from `732f833`, or from a newer commit if the review leads to fixes.

## 6. Technical map (what you need for phase A)

- **Deterministic lockstep core** (`pacman-core.js`, UMD):
  - Timing: 20 Hz ticks (`TICK_MS`=50), each with 10 substeps of 5 ms.
  - Units: millicells (`SCALE`=1000).
  - Randomness: only `rnd()` (mulberry32, with the `rndN` counter). **No** Math.random, Date.now or DOM in the sim.
  - Hashes: `tickHash()` = fnv1a(`snapshot()` + dots). `serialize()`/`restore()` serve late join.
- **Places in `pacman-core.js`** (line numbers are approximate, as of the baseline):

  | Place | Line | Note |
  |---|---|---|
  | `parseLayout` | 89 | `. o - P G`; key = `x*1000+y` |
  | `createWorld` | 113 | |
  | `spawnEnerg` | 268 | |
  | `decideHero` | 380 | eats dots and energizers; win when `dots.size===0` |
  | `decideGhost` | 472 | |
  | `spawnGhost` | 535 | |
  | `resolveEnd` | 573 | |
  | `killCheck` | 585 | |
  | `tick` | 759 | `spawnEnerg(6)` every `RECHARGE_TICKS`=1200 |
  | `snapshot` | 783 | |
  | start block | ~855–899 | |

  - Constants: `POW_MS 8000`, `RESPAWN_MS 3000`, `CT0 520`.
  - Hooks: `setPos`, `ghostSet`, `setWant`, `snap0`, `mazeId()`.
- **Page:**
  - `pac-world.js:49 newWorld(seed,nH)` handles `?maze=` and `?dots=`.
  - End of game: `pac-loop.js:55` and `pac-io.js:8`.
  - `ready`: `pac-keys.js:12` and `pac-render.js`.
  - `pac-rooms.js` goes straight to the room list (there is no solo screen).
- **Relay** `net-server.js` is a stateless courier:
  - `/rooms` ≈271;
  - `mapOptsOf` ≈417;
  - create/join ≈538.
  - Seat count comes from the `@N` suffix. Today the minimum is 2 (`pac-net.js:81`) and the maximum 16.
  - `net-catchup.js` builds worlds for catch-up.
- **Checks:**
  - Node checks: `zsh _v9-work/checkall.sh` (21 files). Results go to `/tmp/checkall/summary.txt`; `rerun.txt` there is stale, so ignore it.
  - **Playwright (changed):**
    - The old path `.../environments/d4d9fc95.../venv` no longer exists. The remaining one is `~/.hermes/installs/e79c24d1e8eec07c/environments/f21fa52142e742e99f8e9fdb833f5a27/venv/bin/python3 -I`.
    - That venv wants browser build 1248, but only 1223 and 1234 are cached. Task 0 ran through a wrapper that passes `executable_path=~/Library/Caches/ms-playwright/chromium_headless_shell-1234/.../chrome-headless-shell` to `BrowserType.launch`; see task-0-report.md.
    - `playwright install` means a download, so **ask the owner** before running it.
    - For phase A, put a wrapper like that in the new folder (e.g. `_v9-work/pw.py`), or get the owner's OK to install.
  - Example of an injected kill: `test-pvp-kill.py`.
- **SDD scripts:** `~/.claude/plugins/cache/superpowers-marketplace/superpowers/7.0.2/skills/subagent-driven-development/scripts/`
  - `sdd-workspace PLAN`
  - `task-brief PLAN N`
  - `review-package PLAN BASE HEAD`
  - Templates `implementer-prompt.md` and `task-reviewer-prompt.md` are one level up. Read `references/fix-loop.md` before every fix round.

## 7. Next step (in this order)

1. **Wait for or finish Task 0** in the old folder (§5). Review it and mark it in the old ledger.
2. **Create the new folder** (from the old folder, after Task 0 is committed):

   ```bash
   cd ~/projects/pacman-scroll-maze && git worktree add -b conquest-a ~/projects/pacman-conquest v9-solo-start
   ```

   - Copy `game_design_document.md`, `docs/` and `.superpowers/sdd/2026-11-14-phaseA-conquest/` into the new folder.
   - Make `.superpowers/` git-ignored there.
   - Commit the docs: `docs: GDD, conquest-first spec, phase A plan`.
3. **In the new folder:**
   - Edit the plan's Global Constraints: replace ":8766" with **8776** (per the ruling in the ledger).
   - Make sure every test that starts a relay or page uses 8776 or its own test port, never 8766.
   - Check that `checkall.sh` does not depend on the old folder's path.
4. **Launch phase A, Task 1** with subagent-driven-development, running every step from the new folder:
   - `sdd-workspace` and `task-brief` (the Task 1 brief was already generated in the old folder; generate it again in the new one);
   - record BASE before dispatching the implementer;
   - after the implementer, run `review-package` and the reviewer.

   Then do Tasks 2→7 without stopping, and finish with a whole-branch review.
5. **When phase A is done:** tell the owner in plain Bulgarian what can now be played and how to start it (the new relay on 8776, the page from the new folder). Then propose a plan for phase B.

## 8. Plan rulings worth remembering

- Task 1's golden hashes are taken **after** Task 0 (from the baseline core).
- Task 4 adds `createWorld({coolTicks})` (default 600, conquest only). The page passes `?cool=`. Task 5 carries `coolTicks` **with the room**, just like `mode`.
- The tower cell must not contain a dot (`dots0` excludes it).
- When the hero dies on the same substep the last dot or tower is taken, the **win** stands.
- The order of `w.dots` is restored exactly on reset, for hash identity.
- The stranger refusal reads `PRIVATE MAZE`.
- The `conquered` message is trusted from the client until the login server exists. Write that in a comment in the code.
