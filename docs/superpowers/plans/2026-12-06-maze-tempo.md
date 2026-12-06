# Maze Tempo Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every maze has a tempo (a speed percent for heroes and ghosts): a base per map from config, times the owner's slider (80..150 %, step 5), changed live with a 5 s countdown on every device and at most once per 20 s.

**Architecture:** A new core plugin `tempo` holds one number in game state (`pct`, plus a pending `next {pct, at}`) and multiplies the speed layer's factor `k` for heroes and ghosts; it is in snapshots and the wire hash, never in the rules hash. The relay owns the truth of the slider (on the world square, beside the fee), checks owner / bounds / cooldown, and stamps a relay-only command `{k:"tempo", pct, at}` into the lockstep stream; a small reconciler stamps the right value when a round starts or wakes on older state. The page gets a slider panel (owner), a countdown line (everyone in the maze), and a badge on the world map and the portal dialog.

**Tech Stack:** Node (ESM in `src/`, CommonJS `.cjs` in `server/`), `node:test`, plain DOM with `<template>` markup in `index.html`, canvas 2D.

**Spec:** `docs/superpowers/specs/2026-12-06-maze-tempo-design.md` (read it first; this plan argues from it).

## Global Constraints

- never touch pacman-core.js
- SOLID/hexagonal, files under 300 lines, dispatch tables instead of nested ifs, no HTML in JS (markup in index.html templates)
- all numbers in numbers-table.js + config.json section `tempo`
- player texts via src/lang (en + bg)
- unit tests per task, run one file at a time with `o=$(node --test --test-reporter=tap test-b0/<f>.test.mjs 2>&1); echo "$o" | grep -E '^# (pass|fail)'`
- commits with `git add <files>` only, Bulgarian messages ending with "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
- never push
- never run deploy/dev-up.sh or restart relays
- Spec values, verbatim: `tempo.base` per map 100 %, `tempo.min` 80, `tempo.max` 150, `tempo.step` 5, `tempo.countdown` 5 s, `tempo.cooldown` 20 s (owner 2026-12-06: 20, not 60). Final tempo = base x adds x slider; the adds list is empty for now.
- The tempo value never enters the rules hash (`sessionHash`). The new numbers and the new plugin move the STD rules hex exactly once (Tasks 1 and 2 re-pin it); after that a slider change must not move it.
- Before starting: `git status --short` in `/Users/dizag/projects/pacman-conquest`. `src/config/config.json`, `src/config/numbers-table.js`, `test-b0/numbers.test.mjs`, `test-b0/session-hash.test.mjs` were being edited by other work when this plan was written. Do not start Task 1 until they are committed; never stage another worker's hunks.
- Use absolute paths in commands (`cd /Users/dizag/projects/pacman-conquest && ...`).

## Review Focus

Each line is pinned by a test in the task named at its end.

1. An old conquered maze (record written before this plan) must still let attackers in: no "different rules" at its portal, and its saved snapshot must restore. (Task 3)
2. A page that joins or reloads during the 5 s countdown must show the same countdown and switch speed on the same tick as everyone else — the pending change lives in the snapshot. (Task 2)
3. The owner moves the slider while the maze sleeps or nobody is seated: the next round must start at the new speed, not the snapshot's old one, and without a countdown. (Task 6)
4. The owner hammers the slider (many messages in one second, values like 81, 500, "120", NaN): one change at most per 20 s, every other message answered with a reason, nothing stamped. (Task 5)
5. A maze changes hands or is freed: the new owner inherits the running tempo (no jump mid-fight); a freed (gray) maze goes back to the map's base. (Task 4)

## File Structure

| File | Responsibility |
|---|---|
| `src/config/tempo.js` (new) | Pure tempo arithmetic shared by relay and page: base of a map, final percent, slider validity. |
| `src/plugins/tempo/index.js`, `tables.json` (new) | Core plugin: layer `tempo`, speed rows, relay-only cmd `tempo`, view data. |
| `server/world/owner-tempo.cjs` (new) | `{t:"tempo"}` from a page: read, check, store, answer. |
| `server/world/tempo-sync.cjs` (new) | Puts the square's tempo into a running room (countdown on change; at once on a round's first join). |
| `src/app/tempo/{model,view,wiring}.js` (new) | Owner's slider panel (MVC, as `src/app/fee/`). |
| `src/adapters/hud-dom/tempo.js` (new) | The countdown line in a maze, from the View. |

---

### Task 1: Numbers and tempo arithmetic

**Files:**
- Modify: `src/config/config.json` (new top-level section `tempo`), `src/config/numbers-table.js` (7 rows)
- Create: `src/config/tempo.js`
- Test: `test-b0/tempo-math.test.mjs` (new); re-pin `test-b0/numbers.test.mjs`, `test-b0/session-hash.test.mjs`

**Interfaces:**
- Produces (in `DEFAULTS` / `w.numbers`): `TEMPO_BASE_PACMAN` (100), `TEMPO_BASE_WEAVE` (100), `TEMPO_MIN` (80), `TEMPO_MAX` (150), `TEMPO_STEP` (5), `TEMPO_COUNTDOWN` (100 ticks), `TEMPO_COOLDOWN` (20000 ms).
- Produces (`src/config/tempo.js`, ESM, pure):
  - `TEMPO_PCT = 100` (the neutral percent)
  - `tempoBase(form: string, nums = DEFAULTS) -> number` — the number whose TABLE row has `at === "tempo.base." + form`; `TEMPO_PCT` for a map with no row.
  - `tempoOf(form: string, slider: number|null|undefined, nums = DEFAULTS, adds: number[] = []) -> integer` — `Math.round(base x each add / 100 x slider / 100)`; a null/undefined slider is `TEMPO_PCT`.
  - `sliderFits(v: unknown, nums = DEFAULTS) -> boolean` — an integer, `TEMPO_MIN <= v <= TEMPO_MAX`, `v % TEMPO_STEP === 0`.

- [ ] **Step 1: Write the failing test** `test-b0/tempo-math.test.mjs`

```js
import { test } from "node:test";
import assert from "node:assert/strict";
const { DEFAULTS } = await import("../src/config/numbers.js");
const { TEMPO_PCT, tempoBase, tempoOf, sliderFits } = await import("../src/config/tempo.js");

test("the spec's numbers", () => {
  assert.equal(DEFAULTS.TEMPO_MIN, 80); assert.equal(DEFAULTS.TEMPO_MAX, 150);
  assert.equal(DEFAULTS.TEMPO_STEP, 5);
  assert.equal(DEFAULTS.TEMPO_COUNTDOWN, 100);   // 5 s in 50 ms ticks
  assert.equal(DEFAULTS.TEMPO_COOLDOWN, 20000);  // 20 s in ms
});
test("base per map; an unknown map is 100", () => {
  assert.equal(tempoBase("pacman-28x31-portals"), 100);
  assert.equal(tempoBase("weave-50x70-portals"), 100);
  assert.equal(tempoBase("no-such-map"), TEMPO_PCT);
  assert.equal(tempoBase("weave-50x70-portals", { ...DEFAULTS, TEMPO_BASE_WEAVE: 110 }), 110);
});
test("final = base x adds x slider, rounded", () => {
  const n = { ...DEFAULTS, TEMPO_BASE_WEAVE: 110 };
  assert.equal(tempoOf("weave-50x70-portals", 120, n), 132);
  assert.equal(tempoOf("weave-50x70-portals", null, n), 110);
  assert.equal(tempoOf("pacman-28x31-portals", 85), 85);
  assert.equal(tempoOf("pacman-28x31-portals", 100, DEFAULTS, [90, 110]), 99);
});
test("slider: integer, in 80..150, on the step", () => {
  for (const v of [80, 100, 120, 150]) assert.equal(sliderFits(v), true, String(v));
  for (const v of [79, 151, 81, 99.5, "120", null, undefined, NaN, Infinity, [100]]) assert.equal(sliderFits(v), false, String(v));
});
```

- [ ] **Step 2: Run** `tempo-math` — Expected: fail (module not found).
- [ ] **Step 3: Add the config section and rows.** `config.json`: `"tempo": { "base": { "pacman-28x31-portals": 100, "weave-50x70-portals": 100 }, "min": 80, "max": 150, "step": 5, "countdown": 5, "cooldown": 20 }`. `numbers-table.js`, a `// ---- maze tempo` block: `TEMPO_BASE_PACMAN: N("tempo.base.pacman-28x31-portals", "plain", 50, 200, "%", ...)`, `TEMPO_BASE_WEAVE` likewise, `TEMPO_MIN: N("tempo.min", "plain", 10, 100, "%", ...)`, `TEMPO_MAX: N("tempo.max", "plain", 100, 300, "%", ...)`, `TEMPO_STEP: N("tempo.step", "plain", 1, 50, "%", ...)`, `TEMPO_COUNTDOWN: N("tempo.countdown", "secTicks", 0, 1200, "ticks", ...)`, `TEMPO_COOLDOWN: N("tempo.cooldown", "secMs", 0, 3600000, "ms", ...)`. Notes are plain English sentences for the future admin page.
- [ ] **Step 4: Implement `src/config/tempo.js`** to the signatures above. `tempoBase` finds the row by its `at` path in `TABLE` (no second list of map names).
- [ ] **Step 5: Run** `tempo-math` — Expected: `# pass 4`, `# fail 0`.
- [ ] **Step 6: Re-pin.** Run `numbers`, `numbers-relay`, `numbers-world`, `numbers-economy`, `numbers-pairs`, `session-hash` one at a time; where a count of rows or the STD hash is pinned, move the pin and add a line in the file's own style ("maze tempo numbers (spec 2026-12-06)"). Expected after: every file `# fail 0`.
- [ ] **Step 7: Commit** — `git add src/config/config.json src/config/numbers-table.js src/config/tempo.js test-b0/tempo-math.test.mjs` plus only the test files you re-pinned; message `Темпо: числата в config (раздел tempo) и сметката основа × добавки × плъзгач`.

---

### Task 2: Core plugin `tempo`

**Files:**
- Create: `src/plugins/tempo/index.js`, `src/plugins/tempo/tables.json`
- Modify: `src/plugins/index.js` (import, append `tempo` last in `STD_PLUGINS`, add to `REGISTRY`)
- Test: `test-b0/tempo-plugin.test.mjs` (new); re-pin the tests that pin the standard set

**Interfaces:**
- Consumes: `CONV.speedPct`, `PERMILLE` (as `src/plugins/artifacts/index.js` `mulArt` uses them); `sumOf` from `src/core/hash.js`.
- Produces:
  - Plugin `{ id: "tempo", version: 1, layers: [tempoLayer], kinds: [], templates: [], tables, methods: { mulTempo }, checks: { hasTempo }, cmds: { tempo }, viewData }`.
  - Layer `tempo`, `kind: "EVENT"`, `deps: ["actors"]`, `modes: ["conquest", "owned"]` (classic has no layer and hashes as before). State `w.layerState.tempo = { pct: 100, next: null }`; `next` is `null` or `{ pct, at }`. `serialize` returns exactly that shape; `check` throws `"restore: invalid layer tempo"` unless `pct` is an integer >= 1 and `next` is null or `{pct: integer >= 1, at: integer >= 0}`.
  - `pctNow(w) -> integer` (exported): `next.pct` when `next` and `w.tick >= next.at`, else `pct`. No timer row: the switch is a pure reading of state and tick.
  - Command `{k:"tempo", pct, at}`: `check(w, seat, c)` = a valid seat, the layer exists, `pct` integer 1..1000, `at` integer >= 0. `apply`: first fold a due `next` into `pct`; then `at <= w.tick` sets `pct` now and `next = null`, else `next = {pct, at}` (a newer command replaces a pending one).
  - `tables.json`: `{ "states": { "tempoOn": ["hasTempo"] }, "speed": { "tempoOn": { "hero": { "pace": [["mulTempo"]] }, "ghost": { "pace": [["mulTempo"]] } } } }`.
  - `mulTempo(acc, { world }) -> { ...acc, k: (acc.k * CONV.speedPct(pctNow(world)) / PERMILLE) | 0 }` — the dots' speed-up (`pace`) stays on top untouched.
  - `viewData(w) -> null` without the layer, else `{ pct: pctNow(w), next: null | { pct, left } }` where `left = next.at - w.tick` in ticks, only while `left > 0`.

- [ ] **Step 1: Write the failing test** `test-b0/tempo-plugin.test.mjs` (worlds as `test-b0/spawn-shield.test.mjs` builds them: `started(Base, { seed: 2, mode: "conquest" })`; speed as `test-b0/artifacts-effects.test.mjs:35` reads it)

```js
const TEMPO = (await import("../src/plugins/tempo/index.js")).default;
const on = (opts = {}) => started(Base, { seed: 2, mode: "conquest", ...opts });
const kHero = (w) => w.machine.value("speed", "hero", "pace", w, w.heroes[0]);
const kGhost = (w) => w.machine.value("speed", "ghost", "pace", w, w.ghosts[0]);
const cmd = (w, pct, at) => w.applyCmd(0, { k: "tempo", pct, at });

test("100 % changes nothing: same {pace, k} as a set without the plugin", () => {
  const a = on(), b = started(Base, { seed: 2, mode: "conquest", plugins: Base.STD_PLUGINS.filter(p => p.id !== "tempo") });
  assert.deepEqual(kHero(a), kHero(b)); assert.deepEqual(kGhost(a), kGhost(b));
});
test("120 % now: k of hero and ghost is 1.2x, pace untouched", () => {
  const w = on(), h0 = kHero(w), g0 = kGhost(w);
  assert.equal(cmd(w, 120, 0), true);
  assert.equal(kHero(w).k, (h0.k * 1200 / 1000) | 0); assert.equal(kHero(w).pace, h0.pace);
  assert.equal(kGhost(w).k, (g0.k * 1200 / 1000) | 0);
});
test("a future `at`: old speed until that tick, new from it on; the view counts down", () => {
  const w = on(), k0 = kHero(w).k, at = w.tick + 5;
  cmd(w, 150, at);
  assert.deepEqual(TEMPO.viewData(w), { pct: 100, next: { pct: 150, left: 5 } });
  while (w.tick < at) { assert.equal(kHero(w).k, k0); w.stepTick(); }
  assert.equal(kHero(w).k, (k0 * 1500 / 1000) | 0);
  assert.deepEqual(TEMPO.viewData(w), { pct: 150, next: null });
});
test("review focus 2: a snapshot taken mid-countdown restores the pending change", () => {
  const a = on(); cmd(a, 80, a.tick + 40); a.stepTick();
  const b = on(); b.restore(JSON.parse(a.serialize()));
  assert.equal(b.wireHash(), a.wireHash());
  for (let i = 0; i < 60; i++) { a.stepTick(); b.stepTick(); }
  assert.equal(b.wireHash(), a.wireHash());
  assert.equal(TEMPO.viewData(b).pct, 80);
});
test("the wire hash sees the tempo; the rules hash does not", () => {
  const a = on(), b = on(), rules = Base.sessionHash(Base.loadPlugins(Base.STD_PLUGINS));
  cmd(a, 120, 0);
  assert.notEqual(a.wireHash(), b.wireHash());
  assert.equal(Base.sessionHash(Base.loadPlugins(Base.STD_PLUGINS)), rules);
});
test("bad commands are refused and change nothing", () => {
  const w = on(), h = w.wireHash();
  for (const c of [{ pct: 0, at: 0 }, { pct: 1001, at: 0 }, { pct: 120.5, at: 0 }, { pct: "120", at: 0 }, { pct: 120, at: -1 }, { pct: 120 }])
    assert.equal(w.applyCmd(0, { k: "tempo", ...c }), false, JSON.stringify(c));
  assert.equal(w.wireHash(), h);
});
test("classic has no tempo layer", () => {
  assert.equal(Base.createWorld({ seed: 2 }).layerState.tempo, undefined);
});
test("a restore refuses a broken layer", () => { /* pct 0, pct "x", next {pct:1} -> throws /invalid layer tempo/ */ });
```

  If the fixture passes a plugin list under another option name than `plugins`, use the name `test-b0/layer-seats.test.mjs` uses for its `NO_BOMBS` world.

- [ ] **Step 2: Run** `tempo-plugin` — Expected: fail (no plugin).
- [ ] **Step 3: Implement the plugin and append it to `STD_PLUGINS`** (comment line in `src/plugins/index.js` in the file's style: "Owner 2026-12-06 appended tempo last").
- [ ] **Step 4: Run** `tempo-plugin` — Expected: `# fail 0`.
- [ ] **Step 5: Re-pin the standard set.** The last time a plugin was appended (commit `5b47012`, spawn-shield) these moved; run each, one at a time, and move only what tempo moved: `plugins`, `cmds` (tempo adds the cmd key `tempo`), `patrol`, `layer-seats` (add `"tempo"` to its `NO_BOMBS` filter), `layer-timers`, `layers`, `session-hash` (new pin + a `notEqual` line for the old value), `wire-hash`, `envelope`, `view` (a `plugins.tempo` entry in conquest views), `outcome`, `golden-new`, `golden-old` (and `golden/cq-cool.json`, regenerated the way that test's header says), `relay-siege`, `world-via`, `numbers-relay`, `numbers-world`. A classic-mode pin must NOT move — if one does, the layer leaked out of its modes: fix the plugin, not the pin.
- [ ] **Step 6: Commit** — the two plugin files, `src/plugins/index.js`, the new test, the re-pinned files; message `Темпо: плъгин в ядрото — слой в снимката, множител на скоростта, команда с отложен тик`.

---

### Task 3: Old records and old snapshots

**Files:**
- Modify: `server/world/record-upgrade.cjs`, `server/world/snap-upgrade.cjs`
- Test: `test-b0/record-upgrade-tempo.test.mjs` (new; model it on `test-b0/record-upgrade-numbers.test.mjs`)

**Interfaces:**
- Produces: `PRE_TEMPO_IDS` (frozen: the 13 standard ids before this plan, ending `"mission", "spawn-shield"`, with `"artifacts"` not `"bombs"`), exported; `isStdOld` also accepts it, so the first CASE gives such a record today's `std.stdIds` and `std.stdRulesHex`. `snap-upgrade.cjs` `ADD.tempo = () => ({ pct: 100, next: null })`.

- [ ] **Step 1: Write the failing test**

```js
test("review focus 1: a record of the pre-tempo standard set takes today's ids and hex", () => {
  const std = stdOf();   // { stdIds, stdRulesHex, rulesOf } as record-upgrade-numbers builds it
  const rec = { code: "c", cid: "o", rules: "00000000", plugins: PRE_TEMPO_IDS.slice() };
  const up = upgradeRecord(rec, std);
  assert.deepEqual(up.plugins, std.stdIds); assert.equal(up.rules, std.stdRulesHex);
  assert.equal(up.plugins.at(-1), "tempo");
  assert.equal(upgradeRecord(up, std), up, "already today's: the same object");
});
test("a custom set without tempo keeps its ids", () => {
  const rec = { code: "c", cid: "o", plugins: ["core-cmds", "towers"], rules: std.rulesOf(["core-cmds", "towers"]) };
  assert.equal(upgradeRecord(rec, std), rec);
});
test("an old snap gets an empty tempo layer and restores in today's set", () => {
  const old = snapWithoutTempo();          // serialize a std conquest world, delete layers.tempo
  const up = upgradeSnap(old, Core.STD_PLUGINS);
  assert.deepEqual(up.layers.tempo, { pct: 100, next: null });
  assert.doesNotThrow(() => freshWorld().restore(up));
  assert.deepEqual(upgradeSnap(up, Core.STD_PLUGINS), up, "a current snap comes back with the same content");
});
test("a set without the tempo plugin gets no tempo layer", () => {
  assert.equal("tempo" in upgradeSnap(old, Core.STD_PLUGINS.filter(p => p.id !== "tempo")).layers, false);
});
```

- [ ] **Step 2: Run** — Expected: fail (`PRE_TEMPO_IDS` undefined).
- [ ] **Step 3: Implement** both edits; extend the header comments of each file with a "Maze tempo (2026-12-06)" paragraph.
- [ ] **Step 4: Run** `record-upgrade-tempo`, then `record-upgrade-artifacts`, `record-upgrade-numbers` — Expected: all `# fail 0`.
- [ ] **Step 5: Commit** — message `Темпо: стар запис и стара снимка се вдигат до днешния набор (порталът не отказва „различни правила“)`.

---

### Task 4: The slider on the world square

**Files:**
- Modify: `relay-world.cjs` (`setTempo` next to `setFee`, lines ~107-136 and the returned object)
- Test: `test-b0/world-tempo.test.mjs` (new; fakes as `test-b0/owner-fees.test.mjs` `setup()`)

**Interfaces:**
- Produces: `grid.setTempo(code: string, v: integer) -> square|null` — sets `sq.tempo = v`, marks the square changed (as `setFee` does) so `homes.saveGrid()` stores it. A square without the field reads as 100. `give(...)` to another owner KEEPS `sq.tempo`; `free(...)` sets it to `null`. Update the header comment ("The grid never creates a `fee` slot...") to name `tempo` too.

- [ ] **Step 1: Write the failing test**

```js
test("setTempo lands on the square and is in changed()", () => {
  const { grid, a } = setup(); grid.changed();
  grid.setTempo(a.code, 120);
  assert.equal(grid.byCode(a.code).tempo, 120);
  assert.deepEqual(grid.changed().map(s => [s.code, s.tempo]), [[a.code, 120]]);
  assert.equal(grid.setTempo("no-such", 120), null);
});
test("review focus 5: a conquest keeps the tempo (the fee resets, the tempo does not)", () => {
  const { grid, a } = setup(); grid.setFee(a.code, 250); grid.setTempo(a.code, 120);
  giveTo(grid, a, "x");                       // the call conquest.cjs makes: read its `give` use
  assert.equal(grid.byCode(a.code).fee, null); assert.equal(grid.byCode(a.code).tempo, 120);
});
test("review focus 5: a freed square forgets its tempo", () => {
  const { grid, a } = setup(); grid.setTempo(a.code, 120);
  freeSq(grid, a);
  assert.equal(grid.at(a.x, a.y).tempo ?? null, null);
});
```

- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4: Run** `world-tempo`, then `owner-fees`, `world-fee`, `fee-on-conquest` — `# fail 0`.
- [ ] **Step 5: Commit** — message `Темпо: плъзгачът се пази на квадрата до таксата; остава при завладяване, нулира се при освобождаване`.

---

### Task 5: Relay — the owner's `{t:"tempo"}`

**Files:**
- Create: `server/world/owner-tempo.cjs`
- Modify: `server/config/relay-limits.cjs:129` and `src/adapters/net-relay/relay-protocol.js:17` (add `"tempo"` to both `RELAY_ONLY` sets and both comments), `server/compose/economy-side.cjs` (build `OwnerTempo`, return it as `ownerTempo`), `server/compose/message-table.cjs` (row `tempo: (ws, m) => ownerTempo.onTempo(ws, m)`), `net-server.js` only if `economy-side` needs a new argument passed (`knowledge`, `clock`)
- Test: `test-b0/owner-tempo.test.mjs` (new)

**Interfaces:**
- Consumes: `tempoOf`, `sliderFits` (Task 1); `grid.setTempo` (Task 4); a `sync` object with `change(code) -> void` (Task 6; a fake here).
- Produces: `class OwnerTempo { constructor({ records, homes, knowledge, sync, clock, nums = DEFAULTS, send = sendTo }) ; onTempo(ws, m) }`.
  - Message in: `{t:"tempo", code}` (read) or `{t:"tempo", code, v}` (set).
  - Answer always `{t:"tempo", code, v, pct, wait}` — `v` the slider as it stands (100 with none; `null` for no square), `pct = tempoOf(sq.form, v, nums)`, `wait` = whole seconds until the next change is allowed (0 = now; `Math.ceil`). A refusal adds `refused: key` (and `n: wait` for the wait one).
  - `REFUSALS` table, first that holds wins: `["refused.tempoOwner", not the record's cid at that square]`, then for a set only: `["refused.tempoValue", !sliderFits(m.v, nums)]`, `["refused.tempoWait", wait > 0]`.
  - A set to the value it already has: answered as saved, nothing stored, no cooldown started, no sync.
  - An accepted set: `grid.setTempo(code, v)`, `homes.saveGrid()`, remember `clock.now()` for that code (in-memory `Map`), `sync.change(code)`, `knowledge.pushKnowers(sq.x, sq.y)` (maps repaint the badge), answer with `wait = TEMPO_COOLDOWN / 1000`.
  - A socket without `ws.cid` gets no answer (as `OwnerFees`).

- [ ] **Step 1: Write the failing test** (fake clock `{ now: () => t }`, fake `sync = { change: (c) => changed.push(c) }`)

```js
test("owner sets 120: stored, saved, synced, answered with the cooldown", () => {
  const s = setup(); s.tempo.onTempo(ws("o"), { t: "tempo", code: s.a.code, v: 120 });
  assert.equal(s.grid.byCode(s.a.code).tempo, 120); assert.equal(s.saved.length, 1);
  assert.deepEqual(s.changed, [s.a.code]);
  assert.deepEqual(s.sent, [{ t: "tempo", code: s.a.code, v: 120, pct: 120, wait: 20 }]);
});
test("a read answers without changing anything", () => {
  const s = setup(); s.tempo.onTempo(ws("o"), { t: "tempo", code: s.a.code });
  assert.deepEqual(s.sent, [{ t: "tempo", code: s.a.code, v: 100, pct: 100, wait: 0 }]);
  assert.equal(s.saved.length, 0); assert.deepEqual(s.changed, []);
});
test("not the owner: refused.tempoOwner (set and read)", () => { /* ws("x") on a.code; ws("o") on "no-such" -> v: null, pct: null */ });
test("review focus 4: bad values refused.tempoValue, nothing stored", () => {
  for (const v of [79, 151, 81, 500, "120", null, NaN, Infinity, 99.5, [100], { v: 100 }]) { /* refused.tempoValue; grid untouched; changed empty */ }
});
test("review focus 4: a second change inside 20 s is refused.tempoWait with the seconds left", () => {
  const s = setup(); set(s, 120); s.t += 15000; set(s, 90);
  assert.deepEqual(s.sent.pop(), { t: "tempo", code: s.a.code, v: 120, pct: 120, wait: 5, refused: "refused.tempoWait", n: 5 });
  assert.deepEqual(s.changed, [s.a.code]);
  s.t += 5000; set(s, 90);
  assert.equal(s.grid.byCode(s.a.code).tempo, 90);
});
test("the same value again: no cooldown, no sync", () => { /* set 100 on a fresh square; then set 120 at once succeeds */ });
test("the cooldown is per maze", () => { /* cid "o" owns a and c: set a, then c at once succeeds */ });
test("tempo is relay-only on both sides", () => {
  assert.equal(require("../server/config/relay-limits.cjs").RELAY_ONLY.has("tempo"), true);
  assert.equal(RELAY_ONLY.has("tempo"), true);   // src/adapters/net-relay/relay-protocol.js
});
```

- [ ] **Step 2: Run** — fail. **Step 3: Implement** the class, the two `RELAY_ONLY` entries, and the wiring. **Step 4: Run** `owner-tempo`, then `economy-side`, `message-router`, `owner-fees` — `# fail 0`.
- [ ] **Step 5: Commit** — message `Темпо: релето приема {t:"tempo"} само от собственика, в граници и стъпка, най-много веднъж на 20 s`.

---

### Task 6: Relay — the tempo reaches the room

**Files:**
- Create: `server/world/tempo-sync.cjs`
- Modify: `server/compose/economy-side.cjs` (build `TempoSync` with `economy.roomStamps`, hand it to `OwnerTempo` as `sync`, subscribe `events.on("joined", (e) => tempoSync.onJoin(e.r))`; pass `events` / `registry` in from `net-server.js` if not already there)
- Test: `test-b0/tempo-sync.test.mjs` (new; fake `stamps = { tickOf: () => T, stamp: (r, seat, c) => { stamped.push(c); return T; } }`)

**Interfaces:**
- Consumes: `RoomStamps.stamp(r, null, c) -> tick|null`, `RoomStamps.tickOf(r) -> tick|null` (`server/mission/room-stamps.cjs`); `readsBase(r)` (`server/mission/seat-marks.cjs`); `registry.get(code)`; `r.plugins` (ids), `r.sq {x, y, gen}`, `r.base.layers.tempo`, `r.cmds`; `tempoOf` (Task 1).
- Produces: `class TempoSync { constructor({ registry, homes, stamps, nums = DEFAULTS }); change(code); onJoin(r) }`.
  - `want(r)`: the square at `r.sq` (same `gen`) -> `tempoOf(sq.form, sq.tempo, nums)`; a room with no square or whose `r.plugins` lacks `"tempo"` -> `null` (nothing is ever stamped into it).
  - `have(r)`: what the round runs at, as far as the relay knows — a `WeakMap` by `r.cmds` of the last percent stamped; first look: `readsBase(r)` -> the base's `layers.tempo` (`next ? next.pct : pct`; unreadable -> `null` = unknown), else 100.
  - `change(code)`: the running room at that code, `want !== have` -> `stamp(r, null, { k: "tempo", pct: want, at: tickOf(r) + nums.TEMPO_COUNTDOWN })`; on a non-null stamp remember `want`. Not running / no live seat: nothing (the square holds the value; `onJoin` brings it in).
  - `onJoin(r)`: `want !== null && want !== have` -> `stamp(r, null, { k: "tempo", pct: want, at: 0 })` (at once, no countdown: a round that starts or resumes), remember on success.

- [ ] **Step 1: Write the failing test**

```js
test("a change in a running room: stamped with the 5 s countdown", () => {
  const s = setup({ T: 400 }); s.sq.tempo = 120; s.sync.change(s.r.code);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 120, at: 500 }]);
});
test("review focus 3: a fresh round of a maze set to 120 gets it at once on the first join, once", () => {
  const s = setup(); s.sq.tempo = 120;
  s.sync.onJoin(s.r); s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 120, at: 0 }]);
});
test("review focus 3: a woken round whose snapshot says 100 while the square says 90", () => {
  const s = setup({ base: { layers: { tempo: { pct: 100, next: null } } }, baseAt: 10 }); s.sq.tempo = 90;
  s.sync.onJoin(s.r);
  assert.deepEqual(s.stamped, [{ k: "tempo", pct: 90, at: 0 }]);
});
test("a snapshot with a pending change that equals the square: nothing stamped", () => {
  /* base tempo {pct: 100, next: {pct: 120, at: 77}}, sq.tempo 120 -> stamped [] */
});
test("nobody live (stamp returns null): not remembered, the next join stamps", () => { /* stamps.stamp -> null, then a working one */ });
test("a room without the tempo plugin, or without a square, is never stamped", () => { /* r.plugins = ["core-cmds"]; r.sq = null */ });
test("a gray maze on a map whose base is 110 starts at 110", () => { /* nums TEMPO_BASE_WEAVE 110, sq.form weave, no sq.tempo -> {pct: 110, at: 0} */ });
test("a new round (new r.cmds) is looked at again", () => { /* r.cmds = new Map() -> onJoin stamps again */ });
```

- [ ] **Step 2: Run** — fail. **Step 3: Implement** and wire. **Step 4: Run** `tempo-sync`, `economy-side`, `room-stamps`, `owned-snap-stamps` — `# fail 0` (if `owned-snap-stamps` pins the exact commands of a woken room, a room at 100 on a 100 square must add none — that is the `want === have` case, not a pin to move).
- [ ] **Step 5: Commit** — message `Темпо: релето вкарва темпото в стаята — с отброяване при смяна, веднага при нов рунд или събуждане`.

---

### Task 7: Relay — tempo on the map and past a portal

**Files:**
- Modify: `server/world/map-knowledge.cjs` (`mapOf` squares), `server/portal/portal-entry.cjs` (`onBeyond`), `server/compose/world-side.cjs` (pass `tempoOf: (sq) => tempoOf(sq.form, sq.tempo, nums)` to both, as `feeOf` is passed)
- Test: extend `test-b0/map-knowledge.test.mjs` and `test-b0/portal-entry.test.mjs`

**Interfaces:**
- Produces: every `{t:"map"}` square gains `tempo: integer` (the final percent; a gray square shows the map's base); every non-null `{t:"beyond"}` `to` gains `tempo: integer`. Constructors take `tempoOf = () => 100` so older tests keep passing.

- [ ] **Step 1: Failing tests** — in each file one test: a square with `tempo: 120` is sent with `tempo: 120`; a square without the field with `tempo: 100`; `to.tempo` present for `mine`, `foreign` and `empty`.
- [ ] **Step 2: Run** both — fail. **Step 3: Implement.** **Step 4: Run** `map-knowledge`, `portal-entry`, `portal-owner-stats`, `worldmap` — `# fail 0`.
- [ ] **Step 5: Commit** — message `Темпо: картата и порталът получават темпото на квадрата`.

---

### Task 8: Page — the owner's slider

**Files:**
- Create: `src/app/tempo/model.js`, `src/app/tempo/view.js`, `src/app/tempo/wiring.js`
- Modify: `src/adapters/net-relay/relay-protocol.js` (`ECON_T` + `"tempo"`; `ECON_OUT.tempo`), `src/adapters/net-relay/relay-api.js` (`net.tempo`) and the lobby line that mirrors `fee` in `relay-presence.js`, `src/app/signals.js` (`NO_ECON.tempo`), `src/app/main.js` (build `TempoWiring`, mount beside every `fee.mount`, `econ.tempo`, call `tempo.refresh()` in `econ.changed`), `index.html` (template + three slots + css next to `.fee`), `src/lang/en/world.js`, `src/lang/en/lobby.js`, `src/lang/bg.js`
- Test: `test-b0/tempo-app.test.mjs` (new; fakes as `test-b0/fee-app.test.mjs`), `test-b0/lang.test.mjs` must stay green

**Interfaces:**
- Consumes: the relay's `{t:"tempo", code, v, pct, wait, refused?, n?}` (Task 5); `DEFAULTS.TEMPO_MIN/MAX/STEP`.
- Produces:
  - `ECON_OUT.tempo(code, v?)` -> `{t:"tempo", code}` when `v === undefined`, `{t:"tempo", code, v}` for a finite `v`, `null` for a bad code or a non-finite `v`. `net.tempo(code, v?) -> boolean`.
  - `TempoModel`: `apply(m)`; `codeFor(place, s)` — the same `PLACES` rule as `FeeModel` (`lobby`, `map`, `hud`; export that table from `fee/model.js` as `OWNED_PLACES` and import it rather than copying); `asked(code) -> boolean` (true once per code: the wiring's read); `panel(place, s, nums) -> { show, code, v, min, max, step, locked, note }` — `v` the last answered slider (100 before any answer), `locked = wait > 0`, `note` = `{key:"tempo.saved", args:{pct}}` after a save, `{key: refused, args:{n}}` after a refusal, `{key:"tempo.wait", args:{n: wait}}` while locked, else `null`.
  - `createTempoView(doc, on)` -> `{ mount(place, host), places(), render(place, panel) }`: clones `<template id="tpl-tempo">`, fills `[data-t]`, sets the range input's `min/max/step/value/disabled`, shows `v + "%"` in `[data-tempo-val]`, the note in `[data-tempo-note]`; the SET button calls `on.save(place, Number(input.value))`.
  - `TempoWiring { constructor({ state, doc, net, nums, createView }); mount(place, host); refresh(); save(place, v); onMsg(m) }` — `refresh()` also sends one read `net.tempo(code)` per code not asked yet.
  - `index.html`: `<template id="tpl-tempo"><div class="tempo"><label><span data-t="tempo.label"></span><input name="tempo" type="range" data-tempo-input><span data-tempo-val></span></label><button type="button" data-tempo-x="save" data-t="tempo.save"></button><div class="tempo-note" data-tempo-note></div></div></template>`; `<div class="tempo-slot" data-slot="tempo"></div>` after each `data-slot="fee"` (in `lobbyPanelTpl` and `tpl-worldmap`); `<div id="hudTempo" class="tempo-slot"></div>` after `#hudFee`.
  - Lang keys (en / bg): `tempo.label` "Maze tempo" / "Темпо на лабиринта"; `tempo.save` "Set" / "Задай"; `tempo.saved` "Tempo will be {pct}%." / "Темпото става {pct}%."; `tempo.wait` "Next change in {n} s." / "Следваща смяна след {n} s."; `refused.tempoOwner` "Only the owner can change the tempo." / "Само собственикът може да сменя темпото."; `refused.tempoWait` "Try again in {n} s." / "Опитай след {n} s."; `refused.tempoValue` "That tempo is not allowed." / "Това темпо не е позволено.".

- [ ] **Step 1: Write the failing test**

```js
test("ECON_OUT.tempo: read, set, bad", () => {
  assert.deepEqual(ECON_OUT.tempo("c"), { t: "tempo", code: "c" });
  assert.deepEqual(ECON_OUT.tempo("c", 120), { t: "tempo", code: "c", v: 120 });
  for (const a of [["", 120], ["c", NaN], ["c", "120"], [5, 120]]) assert.equal(ECON_OUT.tempo(...a), null);
  assert.equal(ECON_T.has("tempo"), true);
});
test("the panel shows only where I own a square, with the config's bounds", () => {
  const m = new TempoModel();
  assert.equal(m.panel("hud", stateOf({}), DEFAULTS).show, false);
  const p = m.panel("lobby", stateOf({ homeCode: "h", mine: new Set(["h"]) }), DEFAULTS);
  assert.deepEqual([p.show, p.code, p.v, p.min, p.max, p.step, p.locked], [true, "h", 100, 80, 150, 5, false]);
});
test("an answer sets the slider, the lock and the note", () => {
  m.apply({ t: "tempo", code: "h", v: 120, pct: 120, wait: 20 });
  /* panel: v 120, locked true, note {key:"tempo.saved", args:{pct:120}} */
  m.apply({ t: "tempo", code: "h", v: 120, pct: 120, wait: 5, refused: "refused.tempoWait", n: 5 });
  /* note {key:"refused.tempoWait", args:{n:5}}, v stays 120 */
});
test("refresh asks the relay once per owned maze; save sends the value", () => {
  /* log: [["h", undefined]] after two refresh(); save("lobby", 130) -> log gains ["h", 130] */
});
test("every tempo key exists in en and bg", () => { /* setLang each; t(key) !== key for the 7 keys */ });
test("index.html has tpl-tempo and the three slots; no markup in src/app/tempo", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /<template id="tpl-tempo">/); assert.equal(html.split('data-slot="tempo"').length - 1, 2);
  assert.match(html, /id="hudTempo"/);
  for (const f of ["model", "view", "wiring"]) assert.doesNotMatch(readFileSync(new URL("../src/app/tempo/" + f + ".js", import.meta.url), "utf8"), /<\w+[ >]/);
});
```

- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4: Run** `tempo-app`, `fee-app`, `lang`, `session-hooks` — `# fail 0`.
- [ ] **Step 5: Commit** — message `Темпо: плъзгач на собственика в лобито, на картата и в лентата`.

---

### Task 9: Page — countdown in the maze, badge on the map and the portal

**Files:**
- Create: `src/adapters/hud-dom/tempo.js`
- Modify: `index.html` (`<div id="hudTempoLine" hidden></div>` in the HUD bar; `<div class="portal-tempo" data-stat="tempo"></div>` in `tpl-portal` after `.portal-held`), `src/app/main.js` (`huds.update` also calls `tempoHud.update(v)`), `src/app/worldmap/model.js` (cells carry `tempo`), `src/adapters/render-canvas2d/world-map.js` (a `BADGE` table beside `GOAL` / `HERE`), `src/app/portal/model.js` (`STATS.tempo`), lang files
- Test: `test-b0/tempo-show.test.mjs` (new); `test-b0/worldmap.test.mjs`, `test-b0/portal-app.test.mjs` stay green

**Interfaces:**
- Consumes: `view.plugins.tempo = { pct, next: null | { pct, left } }` (Task 2); map squares' and `to`'s `tempo` (Task 7); `TEMPO_PCT` (Task 1); `TICK` ms per tick from where `hud.js` takes it.
- Produces:
  - `tempoLine(d) -> null | { key, args }` (pure, exported from `src/adapters/hud-dom/tempo.js`): `next` -> `{ key: "tempo.countdown", args: { pct: next.pct, n: Math.ceil(next.left * TICK_MS / 1000) } }`; no `next` and `pct !== 100` -> `{ key: "tempo.now", args: { pct } }`; else `null`.
  - `createTempoHud(el) -> { update(view) }`: writes `t(key, args)` into `el`, hides it on `null`; a missing element is a no-op.
  - `mapModel` cells: `tempo: integer|null` — the square's percent when it is a number and not 100, else `null` (fog: `null`).
  - Painter: `BADGE = { true: badge, false: () => undefined }`, called `BADGE[c.tempo !== null](ctx, P, c, r)`; `badge` draws `t("map.tempo", { pct })` small in the square's top-left corner in `P.here`'s colour (font size a part of the cell, a named constant beside `HERE_R`).
  - Portal: `STATS.tempo = (to) => ({ key: "portal.stats.tempo", args: { pct: to.tempo } })`; the line is in `stats` only when `to.tempo` is a number and not 100, and for every `whose` (the choice panel for a foreign maze already renders `[data-stat]`; for `mine` / `empty` the label panel hides the line when `stats` has none — keep that).
  - Lang (en / bg): `tempo.countdown` "Tempo {pct}% in {n} s" / "Темпо {pct}% след {n} s"; `tempo.now` "Tempo {pct}%" / "Темпо {pct}%"; `map.tempo` "⚡{pct}%" (both); `portal.stats.tempo` "Tempo: ⚡{pct}%" / "Темпо: ⚡{pct}%".

- [ ] **Step 1: Write the failing test**

```js
test("the countdown line: seconds round up; shown to everyone in the maze", () => {
  assert.deepEqual(tempoLine({ pct: 100, next: { pct: 120, left: 100 } }), { key: "tempo.countdown", args: { pct: 120, n: 5 } });
  assert.deepEqual(tempoLine({ pct: 100, next: { pct: 120, left: 1 } }), { key: "tempo.countdown", args: { pct: 120, n: 1 } });
  assert.deepEqual(tempoLine({ pct: 120, next: null }), { key: "tempo.now", args: { pct: 120 } });
  assert.equal(tempoLine({ pct: 100, next: null }), null);
  assert.equal(tempoLine(undefined), null);     // classic: no plugins.tempo
});
test("the HUD line hides at 100 % and with no element", () => { /* fake el {hidden, textContent}; createTempoHud(null).update(v) does not throw */ });
test("map cells: a badge only off 100", () => {
  const m = mapModel({ here: null, squares: [{ x: 0, y: 0, whose: "mine", tempo: 120 }, { x: 1, y: 0, whose: "foreign", tempo: 100 }, { x: 2, y: 0, whose: "empty" }], fog: [{ x: 3, y: 0 }] });
  assert.deepEqual(m.cells.map(c => c.tempo), [120, null, null, null]);
});
test("the painter writes the badge text on a 120 square and nothing on a 100 one", () => { /* fake ctx recording fillText calls */ });
test("the portal shows the tempo line only off 100", () => {
  assert.deepEqual(choiceOf({ whose: "foreign", label: "A", fee: 100, def: 0, held: 1, tempo: 120 }).stats.tempo, { key: "portal.stats.tempo", args: { pct: 120 } });
  assert.equal("tempo" in choiceOf({ whose: "foreign", label: "A", fee: 100, def: 0, held: 1, tempo: 100 }).stats, false);
});
test("the four keys exist in en and bg; tpl-portal has data-stat=tempo", () => { /* ... */ });
```

- [ ] **Step 2: Run** — fail. **Step 3: Implement.** **Step 4: Run** `tempo-show`, `worldmap`, `portal-app`, `portal-owner-stats-page`, `lang`, `artifacts-hud` — `# fail 0`.
- [ ] **Step 5: Commit** — message `Темпо: отброяване в лабиринта, значка ⚡ на картата и в диалога на портала`.

---

### Task 10: End-to-end on a relay

**Files:**
- Test: `test-b0/tempo-relay.test.mjs` (new; a spawned `net-server.js` on its own free port, helpers as `test-b0/owner-fees.test.mjs` test 6 / `world-fee.test.mjs`; pick a port no other test file uses — `grep -rhn "PORT\|port: 8" test-b0/*.mjs`)

**Interfaces:**
- Consumes: everything above. Produces nothing new: this is the gate that the parts meet.

- [ ] **Step 1: Write the test** — two sockets (owner `o` seated in its conquered maze, a second player seated by transit or attack):
  1. owner sends `{t:"tempo", code, v: 120}` -> hears `{t:"tempo", code, v: 120, pct: 120, wait: 20}`; both seats receive one `X` whose command is `{k:"tempo", pct: 120, at}` with `at` = its tick + `DEFAULTS.TEMPO_COUNTDOWN`;
  2. the second player sends `{t:"tempo", code, v: 90}` -> `refused: "refused.tempoOwner"`, no `X`;
  3. the owner sends 90 at once -> `refused: "refused.tempoWait"`, `n` between 15 and 20, no `X`;
  4. a seat that sends the command itself (`X` with `{k:"tempo", pct: 150, at: 0}`) is dropped by the relay (relay-only): no seat receives it;
  5. the second player's `{t:"beyond"}` towards that maze from a neighbour, or its `{t:"map"}`, carries `tempo: 120`.
- [ ] **Step 2: Run** `tempo-relay` — Expected: `# fail 0`. A failure here is a wiring gap in Tasks 5-7: fix it there, with a unit test in that task's file.
- [ ] **Step 3: Run once more, one file at a time,** every file this plan touched or re-pinned (the lists in Tasks 1-9). Expected: all `# fail 0`.
- [ ] **Step 4: Commit** — message `Темпо: проверка от край до край през релето`.

Do not deploy and do not restart any relay: the owner does that.
