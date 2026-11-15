# B0 — New Structure Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the game page as ES modules in a ports-and-adapters structure: a pure core with layers, a rule decision table and plugins. Classic and Conquest must play bit-identically to today. Corner towers become the first plugin. A working "ghost patrol" player template runs in a new post-conquest `owned` mode, and the relay remembers the owned maze in memory.

**Architecture:** Today's `pacman-core.js` is moved unchanged into `src/core/sim.js` and checked against golden hash runs recorded from the old core. Its state is then split into layers, its collision and eating branches into table rows, and its tower code into `src/plugins/towers/`. Golden runs must stay identical after every step. The page parts become adapters behind ports (render, input, net, assets, HUD) and are wired in `src/app/`. The relay gains three backward-compatible additions and uses the new core for rooms created by the new page.

**Tech Stack:** Plain JS, native ES modules with an importmap, no bundler. Node v24.22.1 (`node --test`; `require()` of ESM works). Canvas 2D. The existing Python Playwright browser gates. `net-server.js` (CJS) is the relay.

**Spec:** `docs/superpowers/specs/2026-11-15-b0-rewrite-design.md` (approved 2026-11-15)

## Global Constraints

**Where to work**
- Work only in `~/projects/pacman-b0` on branch `b0-structure`. Never touch `~/projects/pacman-scroll-maze`, `multiplayer-hotjoin/`, or `_`-prefixed reference files.
- Make local commits only, never push or merge. Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

**Determinism**
- Core speed: 20 ticks/s (`TICK_MS` 50) and positions in millicells (`SCALE`).
- Exactly one seeded RNG chain: mulberry32 via `w.rnd()`.
- No `Math.random`, `Date`, `performance`, DOM or network inside `src/core/` or `src/plugins/*/index.js`.
- Plugin `view.js` files are adapter-side and may use DOM and canvas.

**Golden rule**
- For every golden scenario, the new core's `tickHash()` sequence equals the old core's, tick for tick.
- Conquest scenarios are compared up to and including the win tick; after that, behaviour is new.
- Never change a golden file or an old test to turn red into green.

**Old files stay as the reference**
- `pacman-core.js`, `net-*.js`, `pac-*.js`, `pacman-scroll-maze.html` and the 25 checkall gates keep working on the old files.
- `zsh _v9-work/checkall.sh` must stay as green as at base 1a82721.

**Pre-existing reds**
- `smoke-create.py`, `test-slow-solo.py` S2 and `test-lan4.py` P3 are red at base. Leave them as they are and report them as red.

**Storage**
- Nothing on disk: no localStorage, sessionStorage or cookies for identity, seed, ownership or snapshots.

**Text**
- Lobby and HUD strings are in English.
- Core `w.msg` strings and the snapshot-mismatch message are in Bulgarian.

**Relay**
- Never stop or restart the relays on :8766 or :8776. Tests spawn their own relay with `PAC_PORT=<free port>`, as `_v9-work/test-conquest-net.js` does.
- Old relay messages keep their exact shape. Only the three additions in Task 11 are new.

**Waiting seats**
- Waiting seats are removed from the UI only: no "waiting" room state and no "take a seat" wording.
- Reconnect/BACK/held-seat logic stays, and `probe-take-seat`, `probe-reseat` and `probe-seatpick` stay green.

**Owned maze limits**
- Snapshot size cap is 65536 bytes (the JSON string of `data`).
- Snapshot send period is 600 ticks (30 s), plus one send on close.

**Tooling**
- Do not run `playwright install`.

## Review Focus

1. **Template command arrives on a tick another client already simulated.**
   - Expected: impossible by construction. The `C` message for tick T must be sent before the `I` message that covers T, on the same socket.
   - Test: Task 12, `cmd ordering`.
2. **Malformed or hostile `cmd`** (ghost index out of range, region outside the maze or with no reachable cell, range 0 or 99, unknown kind, sent by a non-owner).
   - Expected: every client rejects it identically, and the hash stays equal.
   - Test: Task 10, `patrol rejects bad params`.
3. **Owned snapshot from an older rules hash, or corrupted/oversized.**
   - Expected: the relay refuses anything over 65536 bytes. A client whose restore hash mismatches starts a clean owned maze and shows `Снимката не пасна — лабиринтът е чист`.
   - Tests: Task 11, `snap too big`; Task 16, `snap mismatch`.
4. **New page joins a room made by the old page, or the reverse.**
   - Expected: refused with `RULES MISMATCH`, never a desync.
   - Test: Task 11, `rules mismatch both ways`.
5. **Reconnect (BACK) into an owned room that started from a snapshot.**
   - Expected: the relay's rebuild starts from the same base, so the hash equals the owner's.
   - Test: Task 11, `bundle from base`.

---

## File map

```
tools/golden/scenarios.cjs   scenario list (opts + scripted ops), shared by old and new core
tools/golden/run.cjs         runScenario(Core, sc) -> {hashes, sums, winTick}
tools/golden/record.cjs      writes golden/<id>.json from the OLD pacman-core.js
golden/*.json                recorded runs (never edited by hand)
test-b0/*.test.mjs           new Node tests (node --test test-b0/)
src/core/index.js            public core API (createWorld, fnv1a, parseLayout, consts, STD_PLUGINS, sessionHash)
src/core/sim.js              the moved simulation
src/core/layers/{terrain,pickups,actors,effects,ownership,registry}.js
src/core/rules/{table,actions,base-rules}.js
src/core/plugins.js          loadPlugins(list) -> merged bundle + hash
src/core/world/world.js      world of mazes (seams)
src/core/view.js             buildView(w, me) -> plain read-only view model
src/plugins/towers/{index,view}.js
src/plugins/ghost-patrol/{index,view}.js
src/ports/*.js               JSDoc typedefs only: render, input, net, assets, hud
src/adapters/render-canvas2d/, assets-pixelnight/, input-keys/, input-touch/, input-bot/, net-relay/, hud-dom/
src/app/{main,loop,lobby,shell}.js
src/harness/pac.js           window.__PAC (same names as pac-harness.js)
index.html                   importmap + <script type="module" src="src/app/main.js">
net-server.js, net-catchup.js   modified (Task 11) — additions only
```

---

### Task 1: Golden baseline from the old core

**Files:**
- Create: `tools/golden/scenarios.cjs`, `tools/golden/run.cjs`, `tools/golden/record.cjs`, `golden/*.json`
- Test: `test-b0/golden-old.test.mjs`

**Interfaces:**
- Produces:
  - `scenarios: Array<{id, opts, ticks, script: Array<{t:number, op:string, ...args}>}>`
  - `runScenario(Core, sc) -> {hashes:number[], sums:Array<{t, s:object}>, winTick:number|-1}`
  - Golden file shape: `{id, ticks, hashes, sums, winTick}`.

**Ops**, applied before `stepTick()` on tick `t`. All of them exist on today's world.
- `start`
- `want{i,d}` → `w.setWant`
- `setPos{i,x,y,h}`
- `ghostSet{i,x,y,h,rest}`
- `eatAllBut{keep:[keys]}` → deletes every other key from `w.dots`
- `snapRestore` → `w2 = Core.createWorld(sameOpts); w2.restore(w.serialize()); w = w2`

Turn inputs come from a scenario-local LCG `s = (s*1103515245+12345)>>>0`, seeded with `sc.id`'s fnv1a. Every 7–23 ticks it sets a random `want` for each hero. This LCG is never `w.rnd`.

**Scenarios** (ticks = 3000 unless noted):

| id | opts | notes |
|---|---|---|
| `cl-gen-1`, `cl-gen-2`, `cl-gen-3` | `{seed:1..3}` | |
| `cl-gen-7-n2` | `{seed:7, nHeroes:2}` | |
| `cl-gen-11-n4` | `{seed:11, nHeroes:4}` | |
| `cl-lay-5` | `{seed:5, layout: mazes/pacman-28x31.txt}` | |
| `cl-restore` | `{seed:2}` | `snapRestore` at 600 |
| `cq-gen-9` | `{seed:9, mode:"conquest"}` | |
| `cq-lay-4` | `{seed:4, mode:"conquest", layout: pacman-28x31}` | |
| `cq-cool` | `{seed:9, mode:"conquest", coolTicks:20}` | `ghostSet` of ghost 0 onto hero 0 at t 50, which forces a death, cool and reset |
| `cq-win` | `{seed:9, mode:"conquest"}` | Mirrors `test-conquest.js` W4: `eatAllBut` one dot + `setPos` across the 4 towers; must reach `winTick >= 0` |

`sums` = `layerChecksums()` every 100 ticks.

- [ ] **Step 1: Write the failing test.** `golden-old.test.mjs` runs every scenario against `require("../pacman-core.js")` and checks:
  - it deep-equals `golden/<id>.json`;
  - `cq-win`'s `winTick >= 0`;
  - `cq-cool`'s hashes include a `coolUntil` phase (assert `w.cq.attempt === 2` at the end).
- [ ] **Step 2:** Run `node --test test-b0/` → expect FAIL (no golden files).
- [ ] **Step 3:** Implement `scenarios.cjs`, `run.cjs`, `record.cjs`.
- [ ] **Step 4:** Run `node tools/golden/record.cjs`, then `node --test test-b0/` → expect PASS, then run `record.cjs` again → `git diff --exit-code golden/`. The recording must be stable.
- [ ] **Step 5:** Commit: `B0 T1: golden runs recorded from the old core`.

### Task 2: Core moved to ES modules

**Files:**
- Create: `src/core/sim.js`, `src/core/index.js`
- Test: `test-b0/golden-new.test.mjs`

**Interfaces:**
- Produces `src/core/index.js` exports, the same as today's UMD return plus the B0 additions:
  - `createWorld(opts)`
  - `fnv1a`
  - `parseLayout`
  - `SCALE`, `TICK_MS`, `SUB_MS`, `DEF_COLS`, `DEF_ROWS`, `KILL2`
- The world object keeps every public field and method the old one has (`maze`, `dots`, `energ`, `heroes`, `ghosts`, `state`, `msg`, `tick`, `cq`, `conquered`, `stepTick`, `tickHash`, `layerChecksums`, `serialize`, `restore`, `setPos`, `ghostSet`, `setWant`, `snap0`, `mazeId`, `start`, `isTower`, `cell`…). Later tasks may move storage, but these names keep working as a facade.

- [ ] **Step 1:** `golden-new.test.mjs` = the same assertions as T1, but against `import("../src/core/index.js")` and the stored golden files. Run it → FAIL (module missing).
- [ ] **Step 2:** Copy `pacman-core.js` into `src/core/sim.js` as an ES module (`export function createWorld…`). Logic is byte-for-byte the same; only the wrapper changes. `index.js` re-exports.
- [ ] **Step 3:** Run `node --test test-b0/` → PASS. Run `node -e 'require("./src/core/index.js")'` → no error; the relay will need this in Task 11.
- [ ] **Step 4:** Commit: `B0 T2: core as ES module, golden green`.

### Task 3: Layers

**Files:**
- Create: `src/core/layers/terrain.js`, `pickups.js`, `actors.js`, `effects.js`, `ownership.js`, `registry.js`
- Modify: `src/core/sim.js`
- Test: `test-b0/layers.test.mjs`

**Interfaces:**
- Each layer module exports `{id, kind, deps, init(w, opts), serialize(w) -> json, restore(w, json), checksum(w) -> uint32}`.
  - ids: `terrain` (kind `STATIC`), `pickups` (`LIVE`), `actors` (`LIVE`), `effects` (`LIVE`), `ownership` (`EVENT`).
- Contents per spec §6:
  - terrain: `maze`, `gsawns`, `reach`
  - pickups: `dots`, `energ`, `dots0`
  - actors: `heroes`, `ghosts`, `spawnQueue`, `gsI`
  - effects: `ct`, `frt`, `sct`, fright/scatter timers
  - ownership: `cq` minus towers, `conquered`, `mode`, `ownerSeat`, `tpl` (empty until T10)
- `registry.js`: `createLayerSet(extraLayers=[]) -> {list, byId, serialize(w), restore(w, json), sums(w) -> {[id]:uint32}}`. Order: deps first, then kind STATIC→DERIVED→EVENT→LIVE, then id. This is the same ordering rule as `net-layers.js`.
- World gets `w.layerSums()` (new). `tickHash()` stays the legacy function. `layerChecksums()` stays equal to `net-layers.js project()`.
- `w.serialize()` = `registry.serialize`. Its format may change, but `restore(serialize())` must be exact.

- [ ] **Step 1:** Tests:
  - `restore(serialize())` gives the same `tickHash` and `layerSums` after 500 ticks of `cl-gen-1` and `cq-gen-9`;
  - a change to one dot changes only `pickups` in `layerSums`;
  - registry order on a set with a fake dep layer.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Move the state into the layers; keep facade getters/setters on `w` for every name in T2's list.
- [ ] **Step 4:** Run `node --test test-b0/` → all PASS, golden included.
- [ ] **Step 5:** Commit: `B0 T3: world state split into layers`.

### Task 4: Decision-table engine

**Files:**
- Create: `src/core/rules/table.js`, `src/core/rules/actions.js`
- Test: `test-b0/table.test.mjs`

**Interfaces:**
- `compileTable(rows, dims) -> {lookup(ctx) -> row|null, hash:uint32, rows}`
  - `dims`: array of dimension names. Base is `["event","a","b","aState","bState","mode","rel"]`, and plugins may append more (default `"*"`).
  - A row is `{id, when:{dim:value|"*"}, then:[[actionName, params]], prio=0}`.
- Matching and errors:
  - **Specificity** = count of non-`"*"` dims. The winner has the highest specificity, then the highest `prio`, then the earliest row.
  - **Overlap error:** two rows with equal specificity and `prio` that can match the same ctx make `compileTable` throw `Error("rules overlap: <idA> <idB>")`.
  - **Unknown dim** in a row throws `Error("rules: unknown dim <name> in <id>")`.
- `lookup` must not scan every row: index by `event` + `a` + `b`, then scan that bucket.
- `hash` = fnv1a of a canonical JSON (rows sorted by id, keys sorted).
- `createActions() -> {register(name, fn), run(w, then, ctx)}`.
  - `fn(w, ctx, params)`; actions run in list order.
  - An unknown action name throws at compile time: `bindActions(table, actions)` checks it.

- [ ] **Step 1:** Tests:
  - specific beats wildcard;
  - prio breaks a tie;
  - row order breaks a prio tie only when they can't overlap;
  - the overlap error message is exact;
  - the unknown dim error;
  - the same rows in a different order give the same `hash`;
  - lookup on 1000 rows touches ≤ bucket size (count via a spy).
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Commit: `B0 T4: decision-table engine`.

### Task 5: Base rules — eating

**Files:**
- Create: `src/core/rules/base-rules.js`
- Modify: `src/core/sim.js` (dot and energizer eating)
- Test: `test-b0/base-rules.test.mjs`

**Interfaces:**
- Consumes: T4.
- Produces:
  - `BASE_ROWS` and `registerBaseActions(actions)`;
  - the world fires `w.fire(ctx)` = lookup + run, or a no-op when nothing matches.
- Rows: `enterCell hero dot` → `eatDot`; `enterCell hero energizer` → `eatEnergizer` (score, fright start, the same as today).
- The call site and the order inside `substep` stay where the old branches were. The action bodies are the old code moved.

- [ ] **Step 1:** Unit tests for the rows on a tiny layout (score delta, dot removed, fright started). Golden must stay green.
- [ ] **Step 2:** FAIL → move the branches → `node --test test-b0/` all PASS (golden included).
- [ ] **Step 3:** Commit: `B0 T5: eating as table rows`.

### Task 6: Base rules — hero/ghost touch and deaths

**Files:**
- Modify: `src/core/rules/base-rules.js`, `src/core/sim.js` (`killCheck`, conquest death→cool→`resetAttempt`)
- Test: `test-b0/base-rules.test.mjs`

Rows (`event:"touch", a:"hero", b:"ghost"`):

| aState | bState | mode | then |
|---|---|---|---|
| alive | normal | `*` | `killHero` (classic: today's death/over path) |
| alive | normal | conquest | `killHero`, `startCool` |
| alive | fright | `*` | `eatGhost` |
| `*` | eyes | `*` | none (row present, empty `then`) |

- [ ] **Step 1:** Unit tests for each row on a tiny layout.
- [ ] **Step 2:** FAIL → move → all PASS. `cq-cool` and test-conquest-like F5 cases (death in the win substep → win) are covered by golden `cq-win`/`cq-cool`. Add an F5 unit test in this file, copied from `test-conquest.js` F5's setup.
- [ ] **Step 3:** Commit: `B0 T6: touch and death as table rows`.

### Task 7: Plugin loader and the towers plugin

**Files:**
- Create: `src/core/plugins.js`, `src/plugins/towers/index.js`, `src/plugins/towers/view.js`
- Modify: `src/core/sim.js` (remove `findTowers`/`isTower`/tower take/win check), `src/core/index.js`
- Test: `test-b0/plugins.test.mjs`

**Interfaces:**
- Plugin shape exactly as spec §11: `{id, version, dims, layers, kinds, rules, actions, templates, hooks:{onCreate, onReset, winCheck, legacyHash}, view}`.
- `loadPlugins(list) -> {dims, layers, kinds, rows, actions, templates, hooks:{name:[fn...]}, ids:["towers@1",...]}`, in fixed list order.
  - A duplicate id throws `Error("plugin twice: <id>")`.
  - A plugin row that overlaps a base row throws via T4.
- `sessionHash(bundle) -> uint32` = fnv1a(`tableHash + "|" + ids.join(",")`). Exported from `index.js`.
- `STD_PLUGINS = [towers, ghostPatrol]`. Until T10 it is `[towers]`.
- `createWorld(opts)` uses `opts.plugins ?? STD_PLUGINS`.
- Towers plugin:
  - layer `towers` `{list:[{key, taken}]}`, only built when `mode === "conquest"` (classic stays bit-identical);
  - row `enterCell hero tower` → `takeTower`;
  - `hooks.winCheck(w)`: all dots gone and all towers taken;
  - `hooks.onReset`: towers untaken;
  - `hooks.legacyHash(w)` returns the tower bitmask that `cqSnap` puts after `|Q`. `cqSnap` keeps its exact string.
- `view.js`: `draw2d(ctx, view, theme)` draws towers the way `pac-render.js` does today.

- [ ] **Step 1:** Tests:
  - `loadPlugins([towers, towers])` throws `plugin twice: towers`;
  - with `plugins: []`, a conquest world has no towers, and win = dots only;
  - `sessionHash` changes when the towers version changes;
  - golden still green with STD.
- [ ] **Step 2:** FAIL → implement → all PASS.
- [ ] **Step 3:** `grep -n "findTowers\|towers" src/core/sim.js` → no hits.
- [ ] **Step 4:** Commit: `B0 T7: plugin loader; corner towers become the first plugin`.

### Task 8: World of mazes (seams only)

**Files:**
- Create: `src/core/world/world.js`
- Modify: `src/core/layers/terrain.js` (cell kind `PORTAL` reserved), `src/core/rules/base-rules.js`
- Test: `test-b0/world.test.mjs`

**Interfaces:**
- `createGameWorld({seed, mazes:[{mazeId, opts}]}) -> {mazes: Map, players: Map<pid,{mazeId, seat}>, place(pid, mazeId, seat), step(inputsByPid), mazeOf(pid)}`.
  - Maze index 0 uses `seed` as-is (bit-identical); maze k>0 uses `fnv1a(seed + ":" + mazeId)`.
  - `step` ticks only mazes with ≥1 player.
- Row `enterCell hero portal`, `rel:"own"` → `enterMaze`, with `guard: "heroConqueredOwn"`.
  - Guards become one more row field: `guard` names a registered predicate; a false guard means the row does not match.
  - `enterMaze` throws `Error("enterMaze: not built in B0")`. No layout contains portals.

- [ ] **Step 1:** Tests:
  - a single maze through `createGameWorld` gives the same hashes as `createWorld` on `cl-gen-1` for 500 ticks;
  - an empty maze does not advance `tick`;
  - the portal row's guard is false for an unconquered hero and true for a conquered one (lookup only, no action run).
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Commit: `B0 T8: world-of-mazes seams`.

### Task 9: Commands and `owned` mode

**Files:**
- Modify: `src/core/sim.js`, `src/core/layers/ownership.js`, `src/core/rules/base-rules.js`
- Test: `test-b0/owned.test.mjs`

**Interfaces:**
- `w.applyCmd(seat, c) -> {ok:boolean, why?:string}`.
  - Deterministic. Invalid input changes nothing. Called by the app/relay at the start of a tick, before `stepTick`, in seat order, then arrival order.
- `c = {k:"own"}`: valid only if `mode==="conquest" && state==="win" && conquered && seat===w.ownerSeat`. Effect:
  - `mode="owned"`, `state="play"`, `msg=""`;
  - fright off;
  - every ghost `tpl=null`.
- `createWorld({mode:"conquest", owned:true, seed})` gives an owned world directly: all dots gone, towers taken, `conquered=true`, `mode="owned"`, `state="play"`.
- `w.rebase()`: only in owned mode. Sets `tick=0`, `simMs=0`, `cq.t0=0`, `cq.coolUntil=-1`. Otherwise it throws `Error("rebase: only in owned")`.
- `rel` dim: `own` if `hero.id === w.ownerSeat`, else `foreign` (in `owned`/`conquest`); `none` in classic. `ownerSeat = 0` (the creator's seat).
- `owned` rows: `touch hero ghost` with `mode:"owned"`, `rel:"own"` → no action; with `rel:"foreign"` → no action (T10 adds the aggressive row).
- Ghosts with `tpl==null` in owned use the existing `scatterMode "walk"` movement.

- [ ] **Step 1:** Tests:
  - `own` rejected in classic, before win, from seat 1 — each `why` is a non-empty string;
  - accepted after `cq-win`'s script;
  - after `own`, 2000 ticks pass with the owner alive while ghosts touch him;
  - `owned:true` creation;
  - `rebase` then `serialize/restore` round-trips;
  - golden still green.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Commit: `B0 T9: commands and owned mode`.

### Task 10: Ghost patrol plugin (player template)

**Files:**
- Create: `src/plugins/ghost-patrol/index.js`, `src/plugins/ghost-patrol/view.js`
- Modify: `src/core/index.js` (`STD_PLUGINS` adds it), `src/core/sim.js` (a `ghostTarget` hook point)
- Test: `test-b0/patrol.test.mjs`

**Interfaces:**
- Template kind `ghost.patrol` with fields `{region:[x0,y0,x1,y1], onDetect:"passive"|"aggressive", range: 1..8}`.
- Commands:
  - `{k:"tpl", ghost:int, kind:"ghost.patrol", region, onDetect, range}`
  - `{k:"tplClear", ghost:int}`
- Validation, in this order. The first failure is the `why`, exact strings:
  1. `mode` not owned → `"not owned"`
  2. `seat !== ownerSeat` → `"not owner"`
  3. ghost index out of range → `"bad ghost"`
  4. unknown kind → `"bad kind"`
  5. region not 4 integers inside the maze with x0≤x1, y0≤y1 → `"bad region"`
  6. no reachable cell in the region → `"empty region"`
  7. onDetect not one of the two → `"bad onDetect"`
  8. range not an integer in 1..8 → `"bad range"`
- The template is stored on the ghost in the ownership layer: `tpl` map `ghostIdx -> params`.
- New dim `gTpl` with values `none` | `patrol-passive` | `patrol-aggressive`. Row: `touch hero ghost`, `mode:"owned"`, `rel:"foreign"`, `gTpl:"patrol-aggressive"`, `aState:"alive"` → `killHero`.
- `hooks.ghostTarget(w, g) -> cellKey|null`:
  - **Patrol:** keep a target cell in the region; pick a new one with `w.rnd()` among the region's reachable cells when it is reached or invalid.
  - **Detect:** BFS path distance from the ghost's cell to each alive foreign hero ≤ `range`. Ties → lowest hero id.
  - **On detect:** `aggressive` → target = that hero's cell; `passive` → flee the hero, using the existing flee logic (`scatterMode "flee"` path).
- `view.js`: draws the region outline in the ghost's colour when the owner's panel is open.

- [ ] **Step 1:** Tests:
  - `patrol rejects bad params`: one case per `why` above, and the world hash is unchanged after each;
  - ghost stays inside the region for 2000 ticks with no foreign hero;
  - with `nHeroes:2` and hero 1 foreign at distance ≤ range, aggressive moves closer within 40 ticks and a touch kills hero 1, while passive increases distance and never kills;
  - two worlds given the same cmds at the same ticks keep equal hashes;
  - golden still green.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Commit: `B0 T10: ghost patrol template plugin`.

### Task 11: Relay additions

**Files:**
- Modify: `net-server.js`, `net-catchup.js`
- Test: `test-b0/relay-b0.test.mjs`, which spawns `node net-server.js` with `PAC_PORT=8831`.

**Interfaces** (all additive; the old page's traffic is unchanged):

1. **`rules` field**
   - On `create`/`join`: optional `rules` (string, ≤16 chars, `sessionHash` as hex).
   - The relay computes `RULES_HEX` from `require("./src/core/index.js")` STD at start.
   - A create with `rules !== RULES_HEX` → `{t:"C", refused:"RULES MISMATCH"}`. A join whose `rules` differs from the room's `r.rules`, including one missing while the other is present → the same refusal.
   - Rooms with `r.rules` use the new core in `buildBundle`; rooms without it use the old core.
2. **`{t:"C", tick, c}` from a seated player**
   - Rejected silently if over 1024 bytes or the tick is not an integer.
   - Forwarded to all room members as `{t:"C", tick, seat, c}`, archived in `r.cmds: Map<tick, Array<[seat,c]>>`, and replayed by `buildBundle` via `w.applyCmd(seat,c)` before `stepTick` (seat order, then arrival order).
   - Name clash: `{t:"C"}` is already used for refusals (`refused` field). Disambiguate by the presence of `c`. Rename the new message to `{t:"X"}` if that is simpler; the choice is the implementer's, record it in the report.
3. **`{t:"ownedSnap", tick, hash, data}`**
   - Accepted only from the room's owner CID in its own conquest room, with `JSON.stringify(data).length ≤ 65536`. Otherwise the reply is `{t:"snapRefused", why}`, with why `"too big"` / `"not owner"`.
   - Stored as `owners.get(cid).snap = {tick, hash, data}`, in memory only.
   - `{t:"home"}` replies add `snap` when present.
   - A conquest `create` by an owner CID that has a snap sets `r.base = snap.data`. `buildBundle` then starts from `createWorld(opts)` → `restore(base)` → `rebase()`.

- [ ] **Step 1:** Tests:
  - `rules mismatch both ways`;
  - an old-page-style create/join with no rules still works, and `r.rules` is absent;
  - a cmd is forwarded and archived;
  - `snap too big` (65537 bytes) → `snapRefused "too big"`;
  - a snap from a non-owner → `"not owner"`;
  - home returns the snap;
  - `bundle from base`: a bundle built from a based room gives `tickHash` equal to a client that did restore+rebase and the same codes.
- [ ] **Step 2:** FAIL → implement → PASS. Then run `zsh _v9-work/checkall.sh` → the same reds as base, none new.
- [ ] **Step 3:** Commit: `B0 T11: relay — rules hash, commands, owned snapshot (additive)`.

### Task 12: Net adapter

**Files:**
- Create: `src/adapters/net-relay/{lockstep,catchup,layers,relay-net}.js` (ESM ports of `net-lockstep.js`, `net-catchup.js`, `net-layers.js`, and the network part of `pac-net.js`), `src/ports/net.js`
- Test: `test-b0/net-adapter.test.mjs` (spawned relay on 8832, two adapters in one process with `ws`)

**Interfaces** — `createRelayNet({url, id, rulesHex}) -> Net`:
- `home(): Promise<{seed, owned:boolean, snap?}>`
- `open(code, {create, mode, map, coolTicks, nick}): Promise<{seat, N, seed, bundle?, base?}>`
- `sendCode(code:int)` — today's turn codes
- `sendCmd(c)` — stamps the tick the next `I` will cover, and sends `C` before that `I`
- `onTick(cb(tick, codes:int[], cmds:Array<[seat,c]>))`
- `sendConquered(tick, hash)`, `sendOwnedSnap({tick, hash, data})`
- `status() -> {stalled, paused, held, lead, dropN, wire}` — what the HUD and harness read
- `close()`

The adapter never touches the world: it only delivers ticks. Reconnect/BACK/resume behaviour is moved unchanged.

- [ ] **Step 1:** Tests:
  - two adapters in one room see identical `(tick, codes, cmds)` streams for 300 ticks;
  - `cmd ordering`: a cmd sent at local tick T is delivered with a tick ≥ the next uncommitted tick and before that tick's codes on both;
  - a create with the wrong `rulesHex` rejects with `RULES MISMATCH`.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Commit: `B0 T12: net adapter behind the Net port`.

### Task 13: View model, render and assets adapters

**Files:**
- Create: `src/core/view.js`, `src/ports/render.js`, `src/ports/assets.js`, `src/adapters/render-canvas2d/render.js`, `src/adapters/assets-pixelnight/theme.js`
- Test: `test-b0/view.test.mjs`

**Interfaces:**
- `buildView(w, me, extras) -> View`:
  - a plain frozen object with everything `pac-render.js` reads today from `world`, `NET` and `HERO`;
  - list them first with `grep -o "world\.[a-zA-Z0-9_]*\|NET\.[a-zA-Z0-9_]*\|HERO" pac-render.js | sort -u`;
  - `extras` carries net status and camera;
  - it includes `heading` (hero direction) for a future rotating camera, and `plugins: {[id]: pluginViewData}`.
- Render port: `createCanvas2D({assets}) -> {mount(el), frame(view, alpha), dispose()}`. Plugin `view.draw2d` is called after the base layers, in plugin order.
- Assets port: `loadAssets(manifest) -> {get(name)}`. Names: `wall`, `dot`, `energizer`, `hero`, `ghost`, `tower`, `bg`, plus the "Pixel night" palette from `pac-render.js`.
- The renderer imports nothing from `src/core/` except `View` typedefs.

- [ ] **Step 1:** Tests:
  - `buildView` output contains no functions and no reference to `w` (structured-clone it successfully);
  - the view of `cq-gen-9` at tick 300 has the 4 towers in `plugins.towers`;
  - `grep -rn "NET\|world\." src/adapters/render-canvas2d` → none.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Commit: `B0 T13: view model, canvas renderer, assets`.

### Task 14: Input, HUD, app loop, lobby

**Files:**
- Create: `src/ports/input.js`, `src/ports/hud.js`, `src/adapters/input-keys/keys.js`, `input-touch/touch.js`, `input-bot/bot.js`, `src/adapters/hud-dom/hud.js`, `src/app/{main,loop,lobby,shell}.js`, `index.html`
- Test: `test-b0/app-smoke.test.mjs` (node: import loop with fake adapters)

**Interfaces:**
- Input port: `create*(target) -> {onIntent(cb), dispose()}`, where an intent is `{k:"dir", d:0..3}` | `{k:"turn", s:-1|1}` | `{k:"cmd", c}`. Keys, touch and bot reproduce today's `pac-keys.js` and touch behaviour.
- `createLoop({core, net|null, render, hud, inputs}) -> {start(), stop(), world(), seat()}`:
  - fixed 50 ms tick with accumulator, as in `pac-loop.js`;
  - solo runs locally;
  - net runs from `onTick`, applying `cmds` then `stepTick`.
- Lobby and shell: the same rooms list, nick, MY MAZE and `?cool=` behaviour as `pac-rooms.js`/`pac-shell.js`, except:
  - no "waiting" room state and no "take a seat" wording;
  - room rows read `live` or `open`, with the buttons `JOIN` / `WATCH`.
- HUD (DOM overlay, no top bar): score, dots %, attempt/cool countdown in conquest, net status line.
- `index.html`: an importmap (empty `imports` is fine; it is reserved for three.js later) plus `<script type="module" src="src/app/main.js">`. The relay already serves `.js` as `text/javascript`.

- [ ] **Step 1:** Tests:
  - the loop with fake render/hud/input runs `cl-gen-1`'s script for 1000 ticks with the same hashes as golden;
  - `grep -rn "waiting\|take a seat" src/app` → none.
- [ ] **Step 2:** FAIL → implement → PASS.
- [ ] **Step 3:** Manual: open `http://127.0.0.1:8833/index.html` (a spawned relay) in the browser pane; play classic solo and MY MAZE. Screenshot both.
- [ ] **Step 4:** Commit: `B0 T14: app wiring, input, HUD, lobby on the new page`.

### Task 15: `__PAC` harness and old browser gates on the new page

**Files:**
- Create: `src/harness/pac.js`
- Modify: every Python browser gate that hard-codes `pacman-scroll-maze.html` — URL line only, via `os.environ.get("PAC_PAGE", "pacman-scroll-maze.html")`
- Test: the existing gates

**Interfaces:**
- `window.__PAC` has exactly the members `pac-harness.js` has today (`init, maze, start, turn, step, net{open, stat, leave, tap, wire, drop, probe}, st, msg, cell, err, snap, ghostsRaw, ghostSet, setPos, traceOn…`) with the same return shapes.
- New members:
  - `__PAC.cmd(c)` — sends a command;
  - `__PAC.view()` — returns `buildView`.

- [ ] **Step 1:** Run every Python gate with the default page → record the base results. Then run them with `PAC_PAGE=index.html`.
- [ ] **Step 2:** Results must match the base: the same greens and the same 3 pre-existing reds. A gate red only on the new page is a bug in the new code, not in the gate.
- [ ] **Step 3:** Commit: `B0 T15: __PAC on the new page; browser gates pass on both pages`.

### Task 16: Command panel, dev visit, owned memory

**Files:**
- Create: `src/adapters/hud-dom/command-panel.js`, `_v9-work/test-b0-owned.py`
- Modify: `src/app/main.js`, `src/app/loop.js`

Behaviour:
- **Win in MY MAZE:** the win screen shows a `COMMAND` button that sends `{k:"own"}`. The page also sends `{t:"conquered"}` exactly as today.
- **Command panel** (owned only):
  - pick a ghost by clicking it;
  - drag a rectangle;
  - choose `passive`/`aggressive` and range 1–8;
  - `APPLY` sends `tpl`; `CLEAR` sends `tplClear`.
- **Snapshot:** every 600 ticks in owned, and on close, the page sends `ownedSnap` with `w.serialize()`.
- **Reopening MY MAZE with a `snap` from home:**
  - restore it, then compare `tickHash` with `snap.hash`, then `rebase()`;
  - on a mismatch, create a world with `owned:true` and set `w.msg = "Снимката не пасна — лабиринтът е чист"`.
- **`?dev=visit`:** local only, no relay. A conquest world with `nHeroes:2`; after `own`, hero 1 is foreign and driven by `input-bot`.

- [ ] **Step 1:** `test-b0-owned.py`, with its own relay port 8834 and `PAC_PAGE=index.html`:
  - win via `__PAC` injections → `COMMAND`;
  - set a patrol on ghost 0;
  - wait 700 ticks;
  - close MY MAZE, reopen it → the dots count, ghost 0's `tpl` and `tickHash` before rebase equal the values saved;
  - **snap mismatch:** a page script corrupts `snap.hash` before restore → the clean owned maze and the Bulgarian message.
- [ ] **Step 2:** `?dev=visit` check in the same file: an aggressive patrol kills hero 1 within 600 ticks when the bot walks into range.
- [ ] **Step 3:** FAIL → implement → PASS.
- [ ] **Step 4:** Run all `node --test test-b0/`, `zsh _v9-work/checkall.sh` and the browser gates with `PAC_PAGE=index.html`. Results: all new tests green and the same 3 pre-existing reds, none new.
- [ ] **Step 5:** Commit: `B0 T16: command panel, dev visit, owned maze remembered by the relay`.
