# Balance check (2026-12-19)

**Owner's words:** take only the idea of the balance check (from Claude-Code-Game-Studios), nothing installed. Design approved in chat 2026-12-19.

**Why:** the numbers of the game are changed one by one; nobody sees when two of them stop fitting together (a maze that pays 45 bombs, one bomb at two prices).

**What:** `node tools/balance.mjs` reads the real numbers of the game, compares each measure with the owner's target and prints a short report in Bulgarian. First domains: economy, speed.

**Verdicts:** `ok` (inside `ok`), `doubt` (outside `ok`, inside `limit`), `broken` (outside `limit`), `noTarget` (no target written: not judged, never a pass).

**Non-goals:** it changes no number, is not part of the page or the relay, does not enter the rules id, and never fails because of a verdict (exit code 1 only when it cannot read or understand its input).

**Parts (SOLID):**
- `facts.mjs` — the only part that knows where the game keeps its numbers; returns plain facts.
- `economy.mjs`, `speed.mjs` — pure: facts -> measures `{id, of?, value}`. A new domain is a new file plus one entry in `tools/balance.mjs`.
- `judge.mjs` — pure: measure + target -> verdict. Checks the targets file.
- `report.mjs` — pure: verdicts + texts -> lines.
- `targets.json` — the owner's targets. `example: true` marks one the owner has not confirmed; the report says so.
- `texts.bg.json` — every text of the report.

**Approaches:** (1) a command with targets in a file — picked; (2) unit tests that go red on bad balance: they would block work for a matter of taste; (3) a one-time written report: goes stale with the next change.

**Limits:** it is arithmetic, not a played game. A maze's income counts only its floor dots, all eaten once: no ghosts, towers, returning dots or deaths.
