# Design: shared-maze FFA rules + 3D renderer + small data backend

Date: 2026-11-14 · Status: DRAFT, awaiting owner approval · Author: Claude (brainstorm session)
Repo: `/Users/dizag/projects/pacman-scroll-maze` (git repo = false; treat files as the source of truth)

## 1. Intent and the why

The owner wants this finished into a beautiful multiplayer Pac-Man-like:
- Every room is ONE shared maze (not parallel instances). Players deny each other by eating the same dots first.
- A powered hero can eat unpowered heroes (direct PvP), ghosts included as a shared AI pool that everyone fears.
- Rooms have a visible "who is winning right now" and a persisted leaderboard of past winners (crown = stat only, no gameplay power).
- Presentation must dramatically improve: the owner chose an isometric/3D look.
- No paid hosting for the socket/realtime layer; a small backend for login + data is fine. Long-term dream (next iterations): no central realtime server at all — one player's machine can carry the communication, switchable when that player leaves.

Success = people can find rooms, fight over one maze, and see who owns it, on free infra.

## 2. Baseline (verified this session)

- Deterministic sim: `pacman-core.js`, fixed-point millicells, 20 Hz ticks, seeded `mulberry32`, no DOM/Date.now inside. Kill-check by squared distance.
- Strict lockstep: `net-lockstep.js` (UMD client, D=3 input delay, batches `[T-B+1..T+D]` with B=8 back, NACK `t:"N"` every 250 ms, tickHash every 5 ticks → "DESINK" freeze). `net-server.js` = stateless courier relay: seed, seat allocation, catchup bundle ("Model E"), stall/pause rules (<300 ms lag, >300 ms shared pause, >10 s disconnect), 16 seat max (`PAC_N`, default-create 4), `/rooms` probe endpoint.
- 21-gate node suite `_v9-work/checkall.sh`; Playwright e2e gates bring their own relay. Playwright venv: `~/.hermes/installs/e79c24d1e8eec07c/environments/d4d9fc954e5441be965193b4a2b03e32/venv/bin/python3 -I` (NOT `/private/tmp/pwvenv`, which no longer exists).
- Preset map `mazes/weave-50x70.txt`: 4 corner energizers + 835 dots, ring orbits, center ghost house. Generator + validator: `gen-weave.js`.
- Uncommitted in-flight: PVP-kill (killer powers → victim dies, `deadTo` display marker excluded from snapshot/tickHash, 8 s auto-exit) + `test-pvp-kill.py`. Never verified end-to-end.
- Known holes (open, from `_v9-work/` docs): `probe-reseat.js` was RED as of 2026-11-09 (last-join input substitution path; fix direction "Izход А" already argued in `HANDOFF-v9-session4.md`); 100% packet loss at join → client silent, hero walks autonomously (suspect `pac-net.js:265` double auto-resume reseat); G4: wiped room code silently recreates a NEW world instead of "room is over".

Project rules that bind this design: never edit product code to silence a red gate — prove the contract met otherwise first; restart relay :8766 after net-code edits; don't touch `multiplayer-hotjoin/` or the ~200 `_` reference files; playwright gates kill by PID.

## 3. Goals

1. **G1 Shared-maze FFA rules** (2–16 heroes, one hero per client; shared dot pool; shared ghost pool; eat rivals while powered).
2. **G2 Time-driven dot economy**: dots regenerate; the refill clock is measured from real consumption, reappearance is staggered ("with gaps").
3. **G3 Ownership as scoreboard**: live "LEADER …" HUD, win condition, persisted leaderboard + room history.
4. **G4 Renderer swap**: Three.js (WebGL2) true-3D isometric with a hero-carried camera; canvas-2D renderer kept as fallback/test path.
5. **G5 Small backend, built local-first**: login, room directory, leaderboard persistence; hosting (free tier only) decided at deploy time.
6. **G6 Transport shaped for later WebRTC migration**: pipe-agnostic message contract; no new coupling to relay specifics.

## 4. Non-goals / anti-goals

- NO WebRTC implementation now (interfaces + honesty about what migration needs; signaling + TURN later).
- NO server-authoritative gameplay; the relay stays a courier. Anything that puts per-tick logic on a server is out.
- Ghost-capture ("when you win a maze, ghosts become yours, StarCraft SCV-style") is NEXT iteration. This design only keeps the hook (§5.6) so it's a data change later, not surgery.
- No art pipeline dependency: procedural geometry/materials first; external assets optional after the look is approved.
- Anti-goal: any wall-clock, float math, or renderer feedback inside the sim. Anti-goal: a look that can't hold 30 fps on a mid phone at 16 heroes + 5 ghosts.

## 5. Core rules (decided with owner unless marked "my call")

### 5.1 One shared world
- One maze per room. One shared dot pool (the maze's dots), 4 corner energizers, one shared AI ghost pool (max 5, spawn triggers rebalanced, §5.6).
- A dot eaten by anyone is gone for everyone until it respawns — that is the denial mechanic.
- Up to 16 heroes per room (transport already caps seats at 16; default-created rooms stay 4 seats, join fills vacancies; room size chosen at create = my call). Observers (hero = -1) unchanged.

### 5.2 Dot economy (owner's "dots are time based" made concrete)
- The maze is partitioned into ~8 fixed zones (exact partition = builder call; zone = a set of cells known at map load, hashable, no per-frame computation).
- Each zone tracks live-dot density. When density drops below 25%, a refill cycle arms.
- Cycle length = the measured time the zone took to drain from 90% down to 25% (rolling measurement), clamped to [10 s, 90 s] sim time; default 35 s when history is short. Owner's rule: "what time is needed to be taken" is calculated from play, not a flat constant.
- When the cycle ends, dots reappear staggered ("with some gap"): up to ~2 dots per tick, chosen by seeded rng within the zone, until the zone returns to ~full density. Never one bulk flood.
- Consequences to tune by playtest: crowded fast rooms refill sooner (nobody starves, the maze stays a fight), quiet rooms stay dense. Denial = temporary slowdown of a rival's route, not permanent starvation.
- Energizers: consumed on eat; respawn at their corner after 90 s (tunable) — the 4-corner race stays live across the match.
- All timers count in SIM TICKS (deterministic), rng seeded; zone density + cycle timers are world state and covered by tickHash. A late-join or replayed client must reproduce identical refill behavior from seed+inputs.

### 5.3 Win / ownership (scale-aware, keeps the owner's 75% spirit)
- Ownership check runs continuously: a player becomes owner when they have taken ALL 4 corner energizers CUMULATIVELY during the match (energizer respawn doesn't reset the count; "holding all four simultaneously" was rejected — with respawning corners it is near-impossible in a crowd, so it is not this iteration's rule) AND lead the crowd by the current threshold: share ≥ X(N) of all dots eaten in the room so far AND ≥ 2.0× the second-place player's count, where `X(N) = clamp(75 − 2.5×(N−2), 40, 75)`% (2 players → 75%, 8 → 60%, 16 → 40%). One tunable constant, not a table.
- Share denominator = total dots eaten by all heroes (refills grow it, so it never runs dry — that's what makes crowding survivable).
- No-owner ending: match cap of 6 min sim time (tunable) → room ends "drained"; leaderboard records it without a crown. (Alternative — continue until breakaway — rejected: boring endgame in crowds. My call.)
- After a win/end: room restocks a fresh maze (new seed) or closes after a short history display (default restock; my call).
- HUD must always show the live leader: "LEADER P2 — 4/4 corners, share 61%" + own rank; the race has to be legible in a 16-player soup.

### 5.4 PvP
- Powered hero touching unpowered hero → victim dies (existing in-flight code). Change vs current: victim RESPAWNS ~3 s later at a spawn far from predators, dazed (≈60% speed for ~2 s). Auto-exit-to-menu after death is REMOVED (it would empty 16-player rooms within a minute); auto-exit stays only for disconnect. Killer gets +100 stat points. Hero-on-hero contact without power does nothing. My call — owner may veto.
- `deadTo` stays a screen marker only; if any physics ever reads it, it MUST join snapshot/tickHash (guard comment + test, per existing rule).

### 5.5 Ghosts
- Shared AI chases the nearest hero (already `leader()`-based); panic mode while any powered hero exists. Rebalance constants for 2–16 heroes: aggression scales mildly with hero count (one curve, playtested).
- Ghost population: the one-shot spawn thresholds (2 + 1 at 80/150/200 dots eaten) DON'T survive a regenerating pool — eaten-dot totals grow unbounded. Replace with continuous pressure: active ghost target = base by hero count (3 below ~6 heroes, 5 above; still capped 5), maintained by slow respawn (e.g. one replacement per ~20 s, seeded) from the ghost-house castings. My call, flagged for playtest. No individual ghost control this iteration.

### 5.6 Hook kept for the next iteration (ghost ownership)
- Ghost AI target selection goes behind one function (target set by owner). Today: all ghosts owned by "room". Future: room winner flips ghost `owner`, they become his escorts/attack dogs. No mechanics, UI, or data for it now — only the seam.

## 6. Determinism & netcode invariants (hard constraints, gate-enforced)

1. `pacman-core.js`: no `Math.*`, no `Date.now`/wall-clock, no DOM. Fixed-point millicells; seeded `mulberry32` only. Refill/respawn timers in ticks.
2. Renderer consumes world state + `camTarget` (and visual-only lerps); writes NOTHING back; consumes no sim rand. New 3D code lives in render modules only.
3. Seed+inputs replay must reproduce any match exactly (incl. refills and PvP kills) — the two-instance desync soak stays the master gate.
4. Late-join catchup must carry zone/timer state (it's world state); a joiner desyncing = gate-red.
5. Bandwidth at 16 seats is small (~input byte/tick/seat, batch 11 slots → <2 KB/s per client); keep per-message batch shape; room cap 16; scaling path = more rooms/relays, never bigger rooms or server-side per-tick state.

## 7. Renderer track (Three.js, true 3D)

- New render module(s) (e.g. `pac-render3d.js`) behind the same world-reading interface as the 2D canvas renderer; HTML gets a renderer selector (default 3D on capable devices, canvas-2D fallback; tests + `window.__PAC` keep using canvas or a no-op headless renderer).
- Signature kept: hero stays the anchor; the 90° turn rotates the world/camera around him (yaw sweep visual, analogous to today's ~105 ms camA lerp). Default = world-rotates variant to preserve the identity; camera-behind-hero chase cam; exact camera feel = throwaway spike + mockups, played by owner before the real renderer pass (my call).
- Geometry: procedural — maze walls as InstancedMesh / merged chunk geometry, floor plane, dots as small emissive quads/instances; NO per-cell objects, NO dynamic point-light storm (max ~3 lights). Cull beyond ~15 cells. Target: 60 fps desktop, 30 fps mid-tier phone, at 16 heroes + 5 ghosts + full weave map.
- Identity pass: palette, wall materials/height, hero/ghost materials, power-state feedback (aura), minimap treatment. Procedural first; textured assets optional later.
- Risk stated to owner and accepted: WebGL costs phone battery and needs a light/shadow tuning pass; canvas-2D fallback is the mitigation.

## 8. Backend + transport tracks

**Backend, local-first (G5):** small Node service (sidecar to the relay or an extension of `net-server.js` — builder call). Scope: anonymous device-id login + optional email; room directory that mirrors relay live state (source of truth for LIVE rooms stays the relay `/rooms`, not the DB — metered-cloud trap avoided); on match end, write result (room code, seed, winner, per-player stats) to storage; global + per-player leaderboard reads (cached client-side, 2 s poll kept only while lobby visible). Same machine can host relay+backend on one Oracle always-free VM; Firebase (Hosting+Auth+Firestore) compared at deploy time only. Cloud data tier must NEVER carry per-tick traffic.
**Transport shaping (G6):** the lockstep message contract stays pipe-agnostic JSON; relay-provided services (seed, seats, archive/catchup, staleness timing) sit behind a client-side transport interface so a future peer-host (one player relaying, switchable on host loss) can serve them. Known migration costs recorded: catchup archive must move to peers; 16-way mesh = 240 channels → star-with-host is the realistic shape; a host peer could forge inputs (hash-check detects, doesn't prevent — anti-cheat is a later iteration); hard NAT ultimately needs paid TURN. None of that is built now; only the seams must not harden against it.
**Known holes to fold in (my call, in Track 1):** G4 wiped-room recreation → "room is over" banner instead of silent new world; the 100%-loss double-reseat suspect gets a real probe before its behavior changes; `probe-reseat.js` red gets the HANDOFF "Izход А" treatment (true recorded inputs in catchup, not zero-substitution) — with a sandbox A/B first, per the docs' own procedure.

## 9. Build order and size (project-sized work, three linked tracks)

Track order = **Rules → Renderer → Backend/data**, one track at a time, each ending with a green gate set:
- **Track 0 — baseline:** re-run `zsh _v9-work/checkall.sh` on the CURRENT working tree (21 gates); record state; verify `test-pvp-kill.py`; restart :8766 relay after any net-code edit. Nothing is built on a possibly-red base (project rule).
- **Track 1 — rules in the sim** (G1, G2, G3 rules + G4's HUD data + §8 holes): shared-pool denial bookkeeping, zone refill economy, respawn/daze, ownership + end conditions, ghost rebalance constants. Gates: two-instance desync soak (multi-seed, 0 divergence), headless 16-seat soak (full-info bots, weave map — node, not 16 browsers), refill-determinism check (joiner reproduces zone state), existing 21 gates stay green.
- **Track 2 — renderer** (G4): spike first (throwaway: rotating-world vs orbit cam, 1 scene), owner plays it, then the real 3D pass + lobby/HUD visual overhaul on top of the already-working rules.
- **Track 3 — backend + lobby data** (G5 + G6 seams): auth, match-result persistence, leaderboard UI, room list against real relay state, deploy shape compared (Oracle vs Firebase) with measured numbers, then deployed.

Why this order: rules without a renderer are testable today (headless gates exist); a renderer without rules would polish a game that isn't fun yet; the backend's interesting question (free-tier costs at scale) can only be measured after the room/leaderboard shapes are real.

## 10. Knobs and open calls (builder's playground — none of these change the shape above)

Zone partition and density thresholds; refill cycle clamp/default; stagger rate (~2 dots/tick); energizer respawn time; daze duration/slow; respawn distance rule; match cap (6 min default); ghost aggression curve for crowds; ownership constants (−2.5/player, ×2.0 lead, 40% floor); default room size (4 seats, cap 16); restock-vs-close after a win; camera default; sidecar-vs-extension for the backend; storage schema (keep it two small tables + one counter-style doc so any free tier fits).

Everything above that is NOT in §10 was decided in the owner conversation: shared maze + denial (owner), PvP eat with respawn (owner model, respawn = my call), time-based dots with measured refill and gapped reappearance (owner, exact scheme = my concretization), leaderboard-only owner (owner), Three.js true 3D keeping the rotating-maze signature (owner), backend local-first with hosting decided at deploy (owner), relay kept as courier this iteration (owner).
