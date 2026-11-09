# ARCHIVE (2026-11-01)

These tests are calibrated for the OLD corridor era (ghost 100%, no recharge,
old rng stream). They are NOT valid measures for Arena v3. Decision by Adit:
new gate = ../test-arena.js (arena geometry: frontal kill radius, PvP block,
convoy, mixed-power kill, +10% speed, 6-hero determinism).

Kept runnable for archaeology only — their `__dirname + "/pacman-core.js"`
paths must be repointed to ../ if you actually run them, and their expected
values assume pre-v3 physics. Do not treat red results as regressions.

- test-v2.js / test-v2-old.js — corridor-scripted maneuvers (30 FAIL on v3,
  expected; T8 determinism sub-check passes).
- test-bot2.js — weak bot (flee<2.4, no power) — dead rules, 0/20 wins.
- debug-t6-repro.js — the repro that proved T6's 0/18 was corridor geometry
  (corridors 16-27 cells), NOT a physics bug. Arena has runs ≥30 and long
  diagonals; covered now by test-arena T1 (seeds 1/11/23).

## ARCHIVE (2026-11-05) — pension by Adit

- test-loopback.js / test-resume.js — stale budget caps from the block/PvP
  era. Their SYNC criterion (prefixBad=-1, no divergence) was GREEN in every
  run; only the "game must FINISH under the tick cap" check stayed red after
  v3-block physics removed the quick endings (random games run 4k-23k+ ticks).
  A/B knob-off proved identical reds on the pre-change core (see
  ../_ab_*.log and HANDOFF-resume-v3.md) — pre-existing, not a regression.
  Transport/recovery coverage continues in the v3-shaped gates:
  test-net.js + test-hydrate-net.js (real WS) and test-rejoin-page.js
  (real page script). Pacman-game win/lose pacing is a design question,
  not a sync question — if revisited, rebuild the caps, do not revive these.
- tmp-loopback-old.js / tmp-resume-old.js — the knob-off A/B copies of the
  same two harnesses (the proof itself; keep next to the originals).

## ARCHIVE (2026-11-08) — pension by Adit (cleanup day)

- test-headless.js — self-retired harness: since v3 physics it prints
  "СКАПНАТ (стар харнес)" and points at its successors (test-arena.js +
  test-bot3.js). The README "Тестове" section now says the same.
- phase-audit.js — audit of the OLD instrumented core (_instr_core.js);
  red by design ("ИМА ПРОБЛЕМ в 7 кейса") — those 10 canary cases live on
  inside the live test-bot3.js / test-win.js (Секция Б), which never run
  this file. Here it cannot even load its core (require points at the
  repo root); the corridor-era red must not be read as a product defect.
- The rest of the pre-v3 one-off litter (debug-*/diag-*/e2e-*/probe
  balance cluster, virtual-client.js and its vc-*.json dumps, tmp-*-old
  A/B copies, loose logs) is in ../_quarantine-2026-11-08/ — nothing
  live referenced them (checked file by file before the move).
