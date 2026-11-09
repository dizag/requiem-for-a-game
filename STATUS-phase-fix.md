# STATUS — pacman-scroll-maze, after the phase fix (2026-11-02)

Read this before acting. It replaces guesswork. Working dir: `/Users/dizag/projects/pacman-scroll-maze`.

## Done and VERIFIED

1. **Diagonal (non-axis) movement bug: FOUND, FIXED, VERIFIED.**
   - Root cause: `resumeCheck` in `pacman-core.js` let a hero change heading while it
     was OFF the cell centre. A heading change mid-segment draws a diagonal and breaks
     the grid logic (collision, dash rules, replay determinism).
   - Fix: turning is allowed only at an exact cell centre. Off centre, a stopped hero may
     only re-arm along its CURRENT axis, and only if both cells of that segment are open.
   - Evidence: `phase-audit.js` — 7 of 10 cases had non-axis segments before the fix,
     0 of 10 after. Only heroes were affected; ghosts were always clean.
   - `test-dual.js`: 5 FAIL -> 0 FAIL. `test-pacman.js`: 19 PASS / 0 FAIL.
   - `stuck-audit.js`: 0 permanently frozen actors after the fix.
   - A/B note: `test-win.js` and `test-bot3.js` give IDENTICAL results on the old core
     and on the fixed core. The fix did not touch them.

2. **Step 3 of the old handoff (regenerate PACKs) is a NO-OP.**
   No `PACK` string exists anywhere in `*.js`. `test-arena.js` and `test-dual.js`
   compare A-vs-B live (`snapshot()` / `tickHash()`), not stored goldens. Nothing to rebuild.

3. **Non-gate files identified** (do not treat their exit code as a red gate):
   `test-mazegap`, `test-headless`, `test-lobby`, `test-render-smoke` — missing or dead harness.

## Open problem — CLOSED 2026-11-02 (task 2: bot policy, DONE)

Bot v6.2 in `test-bot3.js`: chase nearest dot; flee mode = maximize min BFS
distance field from hunting ghosts (+2.5 dot bonus on flee cells); threat = any
hunting ghost at eucl. dist <= 20 with BFS field (depth 30) entry <= 10, exit
<= 14, dead-end penalty -6; target ban after 400 idle ticks.
Result on 20 seeds @ MAXT=25000: **13 wins / 6 deaths / 1 limit, 0 integrity
violations, exit 0** (`_g-bot3-final3.log`, results identical to the original
v6 run — exact reproduction after archaeology via session history).

Tested and REJECTED (do not reopen without new evidence):
- "Committee" stickiness in flee (+1.5 last-dir margin): 13 -> 9 wins. Sticky
  paths walk into corridors; free flickering on open ground survives.
- Anti-ambush 3-tile look-ahead (-4 penalty): 13 -> 11 wins. Ghost distance
  fields are noisy; penalizes safe moves.
Notes on remaining losses: pinch by 2-3 ghosts in narrow corridors (seeds
12/16), pocket loops (7/18/19) — partly fixed by target ban. Wins remain
INFO; the integrity gate (0 violations) is what passes.

## Done 2026-11-02: gate recalibration (task 1), VERIFIED

- New shared instrument `gate-integrity.js`: `measureGame(world, maxTicks,
  drive)` + `integrityOk` + the 10 phase-audit canary cases. FAIL criteria per
  game: non-axis or wall-touching segment; globally frozen run >= 200 ticks
  (the old stagnation break is REMOVED — it cut both legit hover and real
  deadlock); actor stuck in the last 200 ticks while an open direction exists
  and no teammate is nearby (hero=wall blocking is NOT a fault); loopErr.
- The literal clause "0 globally frozen ticks" was calibrated away: the FIXED
  core legitimately has frozen runs of 19-83 ticks at N=4/N=32 (ghosts chase,
  heroes idle). A 0-threshold gate would be permanently red = worthless.
  Deadlock is now >= 200, above everything the fixed core produced.
- Anti-fraud proof DONE (the clause's mandatory part): both gates GREEN on the
  fixed core (test-bot3 30/30 measurements clean; test-win exit 0), both RED
  on `_core_old.js` (exit 1). The canary catches 8/10 cases there (1..58
  non-axis segs). Bot sections pass even on the broken core — bot seeds do not
  trigger the phase bug — that is why the canary section is mandatory.
- `tmp-win-old.js` / `tmp-bot3-old.js` regenerated from the NEW gates (they
  now stay red while the regression lives; run them after any core change).
- Importers of `run()` (probe-pow, diag-noghost, test-pacman) still run;
  `run()` and `botCode` bodies untouched, only the main-block harness changed.
- Full recalsibrated-gate run takes ~25 s per gate. `bot3` env: `SEEDS=N`.

## Superseded history (pre-close notes on task 2, kept for context only)

- Running the SAME 12 random arenas (50x70 dens 0.15) with **zero ghosts** still gives
  0 wins and 12 stalled games, at 43–99.8% dots collected. So ghosts are not the blocker.
- In the stalled games every remaining dot IS reachable from the hero (37/37 and 45/45,
  checked with BFS), and the hero keeps moving (60 unique positions in 60 ticks).
  So it is not a geography trap and not a stuck actor. It is the bot's own policy:
  it hovers in a small pocket instead of walking to a reachable dot.
- Winnability is already proven elsewhere: 7/12 on the FIXED 28x31 map with bot2.
- After recalibration the gates no longer count wins at all; task 2 is bot-skill
  work measured against these facts. First step for it: a per-tick dump on ONE
  stalled seed (bot's chosen dir vs BFS-best dir + why), not a blind rewrite.

## Decisions taken by the user (do not reopen)

1. Recalibrate the gate AND improve bot3 — recalibration first, then the bot.
2. Restart the relay and run the networked gates. Own services (MTPLX, Neo4j, VMs)
   stay untouched — never stop or restart them.

## Networked gates (run 2026-11-02, after the fix)

- Relay starts clean (`/debug` answers). `test-net` PASS (0 divergences over real WS
  sockets, N=2/4, lag, losses). `test-rooms` PASS.
- `test-resume` FAIL and `test-loopback` FAIL are **NOT regressions**: both fail
  identically (or worse) on the pre-fix core. `test-loopback`: 3 problem scenarios now
  vs 5 on the old core — the fix improved it. Their failures are in the lockstep/async
  layer ("не доигра / заседна без причина"), not in movement geometry.
- HTML loads the core via `<script src="pacman-core.js">`. There is NO inline core copy,
  so no rebuild step is needed for the browser build. The HANDOFF warning does not apply.

## Recalibration rule (the anti-cheat clause)

Recalibration is NOT "make the red line green". The criterion must be STRONGER
at catching real regressions. Implemented 2026-11-02 (see the Done section):
non-axis/wall segments = 0; no globally frozen run >= 200 ticks (this replaced
the literal "0 globally frozen ticks", which the FIXED core cannot meet — the
old 200-tick window of stuck-audit.js is the same threshold); no stuck actor
with an open direction; no `loopErr`; win count printed as INFO; a mandatory
canary section replays the 10 phase-audit cases with random input.

Proof requirement MET 2026-11-02: both recalibrated gates are green on the
fixed core and RED (exit 1, 8/10 canary cases) on `_core_old.js`. Keep
`tmp-win-old.js` / `tmp-bot3-old.js` as tripwires: if a future core change
makes them green, the regression is back. Standing rule unchanged: never edit
a validator to make a failing artifact pass — recalibration REPLACES the
criterion with a stronger one, it never lowers it.

## Networked gates — how to run

- Relay: `node net-server.js` on port 8766 (`PAC_PORT` to change). Start it, then check
  `curl http://127.0.0.1:8766/debug` before trusting any e2e result.
- `test-net.js` and `test-resume.js` start their OWN server (`startServer(PORT)`);
  run them with `PAC_LOBBY=800` (default lobby value makes them flaky).
- `e2e-hole.js`, `e2e-one-sided.js`, `e2e-vs-virtual.js` need the external relay AND
  Playwright MCP (`browser_run_code_unsafe`, filename = that file). They are not plain
  `node` runs.
- CPU contention skews timing-sensitive gates. Never run networked gates while a heavy
  headless batch runs. One at a time.

## Sub-agent control protocol (what the user asked to automate)

There is no way to read a child's context percentage. Substitute a WORK BUDGET:

- Give each child one narrow scope and a hard stop condition, not "do all of it".
- Require a checkpoint write before the child may finish.
- Verify the child's claims yourself (re-run the validator). A child summary is a
  self-report, not evidence.
- Then spawn the next child seeded with the checkpoint file.
- Max 1 child at a time, sequential. `delegate_task` action='steer' to redirect mid-run,
  action='stop' to end one.
- Standing rule: never edit a validator to make a failing artifact pass.

## Files added this session (instruments, not product code)

`phase-audit.js` (non-axis counter, takes a core file as arg), `stuck-audit.js`
(frozen-actor classifier: blocked-by-teammate vs no-exit), `diag-stall.js`,
`diag-pin.js`, `diag-frozen.js`, `diag-reach.js`, `diag-noghost.js`, `diag-perfect.js`,
`mk-instr-fixed.js`, `_instr_core.js` (OLD core, instrumented), `_instr_fixed.js`
(FIXED core, instrumented), `_core_old.js`, `tmp-win-old.js`, `tmp-bot3-old.js`.
These are throwaway; clean up only when asked.

## Language rule for this repo

Comments in Bulgarian OR English, never mixed scripts. No stray foreign-script filler.
If a Bulgarian term is uncertain, keep the English word — no calques.

## RESUME POINT (session restart, 2026-11-02, AFTER the recalibration)

Task 1 (gate recalibration) is DONE and verified — see the Done section. Task 2
(bot policy) is ALSO DONE — Bot v6.2, 13/20 wins, 0 integrity violations; the
rejection log and recipe are in the CLOSED section above. Both gates green
(test-bot3 exit 0, test-win WIN GATE PASS), both tripwires red on
`_core_old.js` as required. If a future session restores from
`_bot3-REJECTED-antiamlush-backup.js`, do not — it holds a tested-worse config.

Standing rules that still hold: do NOT weaken the integrity criteria to raise
win counts (wins are INFO, integrity is the gate); start any further bot work
with a per-tick decision dump on one failing seed, not a blind rewrite.

Method notes that still hold:
- The delegation brain host (`delegation.base_url` in config.yaml, was
  `http://192.168.68.104:8020/v1`) was unreachable on 2026-11-02 (100 %
  packet loss). Curl it before any dispatch; max 1 child, sequential, only
  bounded mechanical work; verify the child's claims by re-running.
- Relay on :8766: state unknown now (the old pid note is stale). Check
  `curl http://127.0.0.1:8766/debug`; only one listener may bind. Never
  touch MTPLX (:8007), Neo4j or the VMs.
- Run timing-sensitive gates one at a time; never alongside a heavy batch.