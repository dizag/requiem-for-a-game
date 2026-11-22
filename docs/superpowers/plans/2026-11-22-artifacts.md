# Artifacts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Heroes collect data-described artifacts into a backpack. One artifact is selected at a time, and it changes speed, life, bombs, protection, or gives a jump or a dash. Heroes get life points. The backpack scatters on death and travels between mazes through the relay.

**Architecture:**
- A new `artifacts` plugin (`src/plugins/artifacts/`) is driven by `src/config/artifacts.json`. It absorbs the `bombs` plugin; its fuse, blast and flame code moves in as small files.
- The core gains five things:
  - `hero.hp` (hashed);
  - `w.hurtHero` with a lifecycle row `hero.hurt`;
  - `w.placeHero`;
  - intent codes `use` (was `drop`) and `next`;
  - a `SNAP_V` bump with a one-time upgrade.
- The relay's KitBook keeps the backpack as an absolute `{pack, hp, rescue}`. Agreed `pack` reports set it.

**Tech Stack:** plain ES modules (core and plugins), CommonJS (relay), `node:test` unit tests run as `node test-b0/<file>.test.mjs`, canvas2d render, DOM HUD.

**Spec:** `docs/superpowers/specs/2026-11-22-artifacts-design.md`. Read it fully before any task; section numbers below (§6.x) point into it.

## Global Constraints

- Determinism:
  - The world uses only `w.rnd()`, never `Math.random` or the clock.
  - Every new piece of world state is serialized, checked and restored, and enters `wireHash` through the layer checksum.
  - `hero.hp` enters `tickHash`.
- `pacman-core.js` is legacy. Do not touch it.
- Do not restart relays on :8766 or :8776. Tests use their own ports.
- No HTML strings in JS.
- Use dispatch tables (`{key: fn}`) instead of nested `if` / `switch` on artifact names. No file over ~300 lines.
- Every player-facing text goes through `src/lang/en.js` and `src/lang/bg.js` under keys `art.<type>`, `hud.hp`, `hud.pack`.
- Balance numbers live in `src/config/artifacts.json` (per type) or as global rows in `src/config/numbers.js` (`ART_SPAWN_EVERY`, `ART_ON_MAP`, `HERO_HP`, `HERO_HP_MAX`, `BOMB_SHIELD_DAMAGE`).
- Spec values:

  | Value | Setting |
  |---|---|
  | starting hp | `hero.hp` = 5 |
  | most hp | `hero.hpMax` = 10 |
  | shield points one bomb takes | `bomb.damage` = 2 |
  | bomb with no shield in the way | `bomb.killsHero` = true (kills) |
  | bombs per box | `count` = 3 |
  | most bombs in the backpack | `max` = 10 |
  | bomb price | `price` = 50 |
  | new artifact every | `spawn.every` = 45 s |
  | most artifacts on the floor | `spawn.onMap` = 3 |
  | shield | `hp` 5, `duration` 30 s, `blocks` ["bomb", "shot"] |
  | speed | `speed` 130 %, `duration` 20 s |
  | dash | `speed` 250 %, `duration` 2 s |
  | life | `hp` 2 |

- Do not commit while executing unless the owner has said to run this plan. Commit steps below assume that permission.

## Review Focus

1. **Selected timed artifact while the hero is dead or in a portal.**
   - The timer must not run: time runs only while the hero is alive and in play.
   - Test: Task 6, `timer frozen while dead`.
2. **Two heroes step on the same floor pile in one tick.**
   - The lower hero index takes it all, exactly as with packages.
   - Test: Task 8, `same-tick pickup goes to lower index`.
3. **Death scatter with fewer free cells nearby than piles.**
   - The search widens until every pile is placed. If the map has no room left, the extra piles are dropped and the hero's pack is still emptied.
   - Test: Task 8, `scatter widens and never overlaps`.
4. **A relay kit carrying an unknown type or an over-max count**, from an old store or a tampered page.
   - The relay strips unknown types and clamps counts. The page refuses it the same way.
   - Tests: Task 10, `pack check strips and clamps`; Task 9, `kit pack is clamped in-world`.
5. **`next` with an empty or one-slot pack, and `sel` pointing past the end after the last slot was spent.**
   - `sel` wraps or clamps to a valid index, or to 0 when the pack is empty.
   - Test: Task 5, `sel stays valid after spend`.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/config/artifacts.json` | the catalog (§6.1) |
| `src/plugins/artifacts/catalog.js` | loads and validates the catalog; weighted type pick |
| `src/plugins/artifacts/pack.js` | pure backpack operations (add, spend, select, tick time) |
| `src/plugins/artifacts/effects.js` | table `effect → {use, selected, tick, absorb, speed}` |
| `src/plugins/artifacts/jump.js` | jump target search (§6.6) |
| `src/plugins/artifacts/floor.js` | spawn, pickup, death scatter, reset clearing |
| `src/plugins/artifacts/fuse.js`, `blast.js` | moved from `bombs/`: fuse, cross, flames, once-per-bomb hits |
| `src/plugins/artifacts/layer.js` | layer state: serialize, check, restore, checksum |
| `src/plugins/artifacts/relay-cmds.js` | `kit` / `give` commands (moved out of `mission/index.js`) |
| `src/plugins/artifacts/index.js` | the plugin object: tables, methods, hooks, view name |
| `src/plugins/artifacts/tables.json` | states, spawn, timers, intent, interaction, lifecycle, speed rows |
| `src/plugins/artifacts/view.js` | `viewData` for the renderer and HUD |
| `src/adapters/assets-pixelnight/artifacts.js` | drawing table `name → fn(ctx, x, y, s, theme)` |
| `server/mission/pack-check.cjs` | relay-side pack validation against the catalog |
| `server/world/record-upgrade.cjs` (modify) | old bombs/paid → pack |

The `src/plugins/bombs/` directory is removed at the end of Task 7.

---

### Task 1: Catalog file and loader

**Files:**
- Create: `src/config/artifacts.json` (exactly the JSON in spec §6.1, with `"bomb": {"damage": 2, "killsHero": true}` and bombs `"max": 10`)
- Create: `src/plugins/artifacts/catalog.js`
- Modify: `src/config/numbers.js` (rows `ART_SPAWN_EVERY`, `ART_ON_MAP`, `HERO_HP`, `HERO_HP_MAX`, `BOMB_SHIELD_DAMAGE`, with bounds and help text, read from `artifacts.json`)
- Modify: `src/config/config.json`: remove `bombs.give`, `bombs.max`, `bombs.recharge` and `shop.bombPrice`. Grep for every reader of these four and point it to the catalog or the new rows.
- Test: `test-b0/artifacts-catalog.test.mjs`

**Interfaces:**
- Produces:
  - `loadCatalog(json) -> Catalog`. It is frozen: `{spawn, hero, bomb, types: {[name]: Row}, names: string[]}`, with `names` sorted. Every `duration` is converted to ticks (`durTicks`). It throws `Error("artifacts: <type>.<field> ...")` on a bad row.
  - `CATALOG` is the loaded default.
  - `pickType(cat, rnd) -> name | null`. It picks weighted by `spawnChance` over `names` in sorted order and returns null when every weight is 0.
  - `EFFECTS_KNOWN = ["bombs","shield","speed","dash","jump","life"]`.

- [ ] **Step 1: Write the failing tests**
  - `default catalog loads`:
    - `CATALOG.types.bombs.max === 10`;
    - `CATALOG.types.shield.durTicks === 600` (30 s × 20);
    - `CATALOG.bomb.killsHero === true`.
  - `unknown effect throws`: `assert.throws(() => loadCatalog({...ok, types: {x: {effect: "fly"}}}), /artifacts: x.effect/)`.
  - `bad numbers throw`, one case each:
    - `count: -1`;
    - `duration: 0` on a timed effect;
    - `speed: 0`;
    - `spawnChance: -1`;
    - `max < count`.
  - `pickType is weighted and seeded`:
    - with a stub `rnd` returning 0 → first name with weight > 0;
    - with 0.999 → the last;
    - all weights 0 → null.
- [ ] **Step 2: Run them and check they fail.** Run `node test-b0/artifacts-catalog.test.mjs`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement `catalog.js`.** Validation is a table `field → check(row) -> bool`, plus a per-effect list of required fields.
- [ ] **Step 4: Run the tests.** Run `node test-b0/artifacts-catalog.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** with message `artifacts T1: catalog file and loader`.

### Task 2: Core — hero hp and hurtHero

**Files:**
- Modify: `src/core/sim.js`:
  - `newHero` gets `hp: NUM.HERO_HP`;
  - `tickHash` adds `hp`;
  - `serialize` / `restore` cover `hp`;
  - add `w.hurtHero` next to `w.killHeroes` (~line 732);
  - revive paths (rescue respawn, attempt reset, reseat) set `hp = NUM.HERO_HP`.
- Modify: `src/config/layers/lifecycle.json`: add an empty `hero.hurt` slot documented in its `//`.
- Modify: `src/core/units.js`: `SNAP_V = 3`.
- Test: `test-b0/core-hp.test.mjs`

**Interfaces:**
- Produces:
  - `w.hurtHero(h, amount, source, by) -> "none" | "hurt" | "died"`. The steps, in order:
    1. If `shieldOn(w, h)` → `"none"`.
    2. Run `MACH.value("lifecycle","hero","hurt", w, {hero: h, amount, source})`. The rows return the amount left over (an integer). With no row, the full amount is left over.
    3. If nothing is left over → `"none"`.
    4. If `source`'s kill rule says kill (`KILLS[source](w)`; for `"bomb"` that is `CATALOG.bomb.killsHero`; for `"shot"` it is false), or `h.hp - left <= 0` → `w.killHeroes([{h, by}])`. Return `"died"` if the hero is among the victims. If spared (rescue), return `"hurt"` and leave hp unchanged.
    5. Otherwise `h.hp -= left` → `"hurt"`.
  - `h.hp`, an integer in 1..`HERO_HP_MAX` for a live hero.

- [ ] **Step 1: Write the failing tests**
  - `new hero has hp 5`.
  - `hp enters tickHash`: changing `h.hp` changes `w.tickHash()`.
  - `shot takes hp`: `hurtHero(h, 2, "shot")` → `"hurt"` and `h.hp === 3`.
  - `shot at last hp kills`: `hp = 1`, then `hurtHero(h,1,"shot")` → `"died"` and `!h.alive`.
  - `bomb kills at full hp`: `hurtHero(h, 2, "bomb")` → `"died"`.
  - `safe window blocks`: with `layerState.mission.safe[h.id] = w.tick + 10`, the call returns `"none"` and the hero is alive.
  - `hurt row absorbs`: a test plugin's `hero.hurt` row returns 0 → `"none"`.
  - `revive restores hp`: after a conquest `onReset`, `hp === 5`.
  - `snapshot round-trip keeps hp`.
- [ ] **Step 2: Run them and check they fail.** Run `node test-b0/core-hp.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement it in `sim.js`.** The kill rule is the table `KILLS = {bomb: (w) => ..., shot: () => false}`.
- [ ] **Step 4: Run `node test-b0/core-hp.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Run the core suites** `node test-b0/sim*.test.mjs test-b0/conquest.test.mjs` and the rest of `test-b0/` that touch snapshots. Expected: only golden or `SNAP_V` mismatches, which are re-recorded in Task 12. Note which ones.
- [ ] **Step 6: Commit** with message `artifacts T2: hero hp and hurtHero`.

### Task 3: Core — placeHero, intents use/next, keys and touch

**Files:**
- Modify: `src/core/units.js`: `INTENT = ["none","left","right","back","use","next"]`.
- Modify: `src/core/sim.js`: add `w.placeHero(h, x, y, heading)`. It snaps to the cell centre in mc, keeps `moving` and `want = heading`, resets `bacc`, and calls the same cell-enter path as normal movement (`heroAtCenter`), so pickups fire.
- Modify: `src/config/layers/intent.json`: rename `drop` to `use` in the comment and add `next` (no base row).
- Modify: `src/app/loop.js:16,38`: `DROP` → `USE = INTENT.indexOf("use")`, and add `NEXT`.
- Modify: `src/adapters/input-keys/keys.js`:
  - `" "` → `{k:"use"}`;
  - add `"e"` → `{k:"next"}, repeat:false`.
- Modify: `src/adapters/input-touch/touch.js`: the pair → `{k:"use"}`. The pack HUD tap sends `{k:"next"}` (wired in Task 11).
- Modify: every grep hit of `"drop"` as an intent name (bot, tests).
- Test: `test-b0/core-intents.test.mjs`

**Interfaces:**
- Produces:
  - `w.placeHero(h, cx, cy, heading) -> void`, with cell coordinates;
  - the intent names `"use"` (code 4) and `"next"` (code 5).

- [ ] **Step 1: Write the failing tests**
  - `INTENT codes`: `INTENT.indexOf("use") === 4` and `INTENT.indexOf("next") === 5`.
  - `placeHero moves to centre`:
    - `x === cx*1000` and `y === cy*1000`;
    - `h.h === heading`.
  - `placeHero fires enterCell`: placing a hero on an energizer cell eats it.
  - `space key emits use`, and `e key emits next`, using the keys adapter map.
- [ ] **Step 2: Run them and check they fail.** Run `node test-b0/core-intents.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement it.** Then fix every test that sent `"drop"`.
- [ ] **Step 4: Run** `node test-b0/core-intents.test.mjs` and the bombs suites. Expected: PASS. The bombs suites stay green because bombs still answers code 4 under the new name until Task 7.
- [ ] **Step 5: Commit** with message `artifacts T3: placeHero, use/next intents`.

### Task 4: Pack operations

**Files:**
- Create: `src/plugins/artifacts/pack.js`
- Test: `test-b0/artifacts-pack.test.mjs`

**Interfaces:**
- Consumes: `Catalog` (Task 1).
- Produces (all pure; they mutate only the passed slot list):
  - A slot is `{type, count, left, hp}`. `left` and `hp` are null for types that have no time or hp.
  - `fresh(cat, type) -> {left, hp}`: full values for one piece.
  - `addTo(slots, cat, type, count, left?, hp?) -> leftover`.
    - It finds the slot of `type`, or appends a new one at the end (pickup order).
    - It caps at `max`.
    - An added pile with its own `left`/`hp` (a dropped pile) only sets the current piece's values when the slot was empty.
  - `spendOne(slots, i, cat) -> void`.
    - It does `count - 1`; the next piece starts with `fresh`.
    - At count 0 it removes the slot.
  - `nextSel(slots, sel) -> sel`: `(sel+1) % len`, or 0 when empty.
  - `clampSel(slots, sel) -> sel`.
  - `tickSlot(slots, i, cat) -> void`: `left - 1`; at 0 it calls `spendOne`.
  - `absorb(slots, i, cat, amount) -> leftover`: the shield. It takes `min(hp, amount)`; at hp 0 it calls `spendOne`.

- [ ] **Step 1: Write the failing tests**
  - `stacks same type`: two jumps → one slot with `count 2`.
  - `caps at max and returns leftover`: 9 bombs + 3 → `count 10`, leftover 2.
  - `pickup order`.
  - `spend removes empty slot`.
  - `timed piece rolls over`: speed with count 2, `left` ticked to 0 → `count 1` and `left === durTicks`.
  - `shield absorbs then breaks`: hp 5.
    - absorb 2 → leftover 0, hp 3;
    - absorb 2 → leftover 0, hp 1;
    - absorb 2 → leftover 1, and the slot is gone.
  - `sel stays valid after spend` (Review Focus 5):
    - `clampSel([],3) === 0`;
    - `clampSel(two slots, 5) === 1`;
    - `nextSel([], 0) === 0`.
- [ ] **Step 2: Run them and check they fail.** Run `node test-b0/artifacts-pack.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `pack.js`.**
- [ ] **Step 4: Run `node test-b0/artifacts-pack.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Commit** with message `artifacts T4: pack operations`.

### Task 5: Layer, plugin shell, select and next

**Files:**
- Create: `src/plugins/artifacts/layer.js`, `index.js` and `tables.json` (states and intent rows only for now).
- Modify: `src/plugins/index.js`: add `artifacts` after `ghostAmbush`. `bombs` stays registered until Task 7 and is removed there.
- Test: `test-b0/artifacts-layer.test.mjs`

**Interfaces:**
- Produces:
  - Layer `artifacts`: `{pack: {[id]: Slot[]}, sel: {[id]: int}, dash: {[id]: ticks}, floor: [{key, type, count, left, hp}], bombs: [], flames: [], hit: {[bombId]: heroId[]}}`.
    - `bombs` and `flames` take the old shape plus a bomb `id` (a running counter `nextBomb` in the layer).
  - Helpers exported from `layer.js`:
    - `artOf(w)`;
    - `packOf(w, h) -> Slot[]` (it creates the entry);
    - `selOf(w, h) -> Slot | null`;
    - `setPack(w, h, slots, hp?)`.
  - The intent rows:
    - `next` → method `selectNext`, which calls `nextSel`;
    - `use` → method `useSelected` (Task 6 fills it; for now: `turnBack`).

- [ ] **Step 1: Write the failing tests**
  - `layer round-trips`: serialize → restore gives an equal state, and the checksum is equal.
  - `bad snapshot throws`: one case per field.
  - `checksum enters wireHash`: changing `sel` changes `w.wireHash()`.
  - `next cycles selection`: a pack of 3 slots, three `next` intents → sel 1, 2, 0.
  - `use with empty pack turns back`: the hero's `want` is reversed.
- [ ] **Step 2: Run them and check they fail.** Run `node test-b0/artifacts-layer.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement the layer, plugin and intent rows.** Follow `bombs/index.js`'s `VALID` / `CHECKED` pattern.
- [ ] **Step 4: Run `node test-b0/artifacts-layer.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Commit** with message `artifacts T5: layer, select and next`.

### Task 6: Effects (shield, speed, dash, life, jump use)

**Files:**
- Create: `src/plugins/artifacts/effects.js`, `jump.js`.
- Modify: `index.js` and `tables.json`:
  - lifecycle `hero.hurt` row → `absorbHit`;
  - timers `world.tick` row → `artTick`;
  - speed row: state `artFast` → hero pace `[["mulArt"]]` (method returns the `speed` % of the active dash, else the selected speed, taking the larger; base 100).
  - the `use` intent: state `useOk` → `useSelected`, state `!useOk` → `turnBack`.
- Test: `test-b0/artifacts-effects.test.mjs`, `test-b0/artifacts-jump.test.mjs`

**Interfaces:**
- Consumes: `w.hurtHero`, `w.placeHero` (Tasks 2 and 3); `pack.js` (Task 4).
- Produces:
  - `EFFECTS[effect]` = `{use?(w,h,slot,i) -> bool, timed: bool, absorb?(w,h,i,source,amount) -> leftover, speed?(slot) -> %}`.
    - `use` returns false when nothing happened (the hero then turns back).
    - Each kind of artifact gets exactly the parts that apply to it:
      - **shield:** `timed`, `absorb` (only when `source` is in `blocks`);
      - **speed:** `timed`, `speed`;
      - **dash:** `use`, which sets `dash[id] = durTicks` and calls `spendOne`;
      - **life:** `use`, which returns false at `hpMax`; otherwise `hp = min(hpMax, hp + row.hp)` and `spendOne`;
      - **jump:** `use`, through `jumpTarget`;
      - **bombs:** `use`, added in Task 7.
  - `jumpTarget(w, h) -> {x, y} | null` (§6.6):
    - A is the hero's cell plus the heading. If the hero is between cells, it uses the cell it is moving to.
    - The jump needs A to be a wall (`!w.cell(A)`) or to hold a ghost or another hero.
    - The jump needs B (A plus the heading) to be on the map, `w.openFor.hero(B)`, not a portal cell (a portals plugin query; with no plugin, no portals), and free of ghosts and heroes.
  - `artTick` runs for every alive hero in play:
    - the selected slot `timed` → `tickSlot`;
    - `dash[id] -= 1` while > 0.

- [ ] **Step 1: Write the failing tests** (`artifacts-effects.test.mjs`)
  - `selected speed is faster`: on a corridor, after 40 ticks the hero with speed 130 has moved more mc than a twin world without it (the same seed).
  - `speed timer runs only while selected`: select speed, run 10 ticks → `left === durTicks-10`; `next` to another slot, run 10 → unchanged.
  - `timer frozen while dead` (Review Focus 1).
  - `dash runs out even after switching`, and `dash and speed take the larger`.
  - `life adds hp up to max`:
    - hp 9 + life 2 → 10, slot spent;
    - at 10 → not spent, and the hero turned back.
  - `shield absorbs bomb points`: shield selected, `hurtHero(h,2,"bomb")` → `"none"`, shield hp 3.
  - `shield unselected does not absorb`: → `"died"`.
  - `shield ignores ghosts`: a ghost collision kills a shielded hero.
  - `third bomb breaks shield and kills`: hp 5 → 3 → 1 → `"died"`.
- [ ] **Step 2: Write the failing tests** (`artifacts-jump.test.mjs`), one per case of §6.6:
  - over a single wall → lands;
  - over a ghost → lands;
  - over a hero → lands;
  - empty A → null and not spent;
  - double wall (B wall) → null;
  - B off map → null;
  - B a portal → null;
  - B the ghost house or a tower → null;
  - B occupied → null;
  - two jumps → `count` 2 → 1;
  - a jump onto a dot eats it (it goes through `placeHero`).
- [ ] **Step 3: Run both test files and check they fail.**
- [ ] **Step 4: Implement `effects.js`, `jump.js` and the rows.**
- [ ] **Step 5: Run both test files.** Expected: PASS.
- [ ] **Step 6: Commit** with message `artifacts T6: shield, speed, dash, life, jump`.

### Task 7: Bombs move into artifacts

**Files:**
- Move:
  - `src/plugins/bombs/blast.js` → `src/plugins/artifacts/blast.js`;
  - the fuse, burn and detonate code from `bombs/index.js` → `src/plugins/artifacts/fuse.js`.
- Modify `fuse.js`: `flameHits` calls `w.hurtHero(h, CATALOG.bomb.damage, "bomb", by)` once per (bomb id, hero) pair, recorded in `hit`.
  - A flame cell keeps the `id` of the bomb whose fire it is (the latest, as today with `by`).
  - Ghost hits are unchanged.
  - `hit[id]` is dropped when that bomb's last flame goes out.
- Modify: `effects.js`: `bombs.use` is the old `dropBomb` (no bomb on the cell → drop, `spendOne`).
- Delete: `src/plugins/bombs/` and its line in `src/plugins/index.js`.
- Modify the users of `bombs/index.js`. Grep for `plugins/bombs`:
  - `paid.js` → gone;
  - `mission/index.js` → Task 9;
  - `view` → Task 11.
- Modify: `test-b0/bombs*.test.mjs`. Port them to `artifacts` (rename to `artifacts-bombs-*.test.mjs`). Keep every behaviour test whose rule did not change.
  - Drop: the box and stock tests (covered in Task 8) and the paid tests (Task 9).
- Test: `test-b0/artifacts-bombs-hits.test.mjs` (new cases).

**Interfaces:**
- Produces: `dropBomb(w, h) -> bool` in `fuse.js`, used by `EFFECTS.bombs.use`.

- [ ] **Step 1: Write the failing tests**
  - `one bomb hurts once`: shield selected, hero standing in a flame for `bombs.flame` seconds → shield hp 3, not 1.
  - `walking into live flame hurts`: the hero enters a burning cell → it is hit once.
  - `chain bombs hurt separately`: two bombs in a chain on a shielded hero → shield hp 1.
  - `bomb kills unshielded hero`.
  - `use with bombs selected drops`, and `use on a bombed cell turns back`.
- [ ] **Step 2: Run them and check they fail.**
- [ ] **Step 3: Move and implement the code.** Delete `bombs/`.
- [ ] **Step 4: Run** `for f in test-b0/artifacts-*.test.mjs; do node $f || echo FAIL $f; done`. Expected: no FAIL.
- [ ] **Step 5: Commit** with message `artifacts T7: bombs are an artifact; hits once per bomb`.

### Task 8: Floor — spawn, pickup, death scatter, reset

**Files:**
- Create: `src/plugins/artifacts/floor.js`.
- Modify: `tables.json`:
  - timers `world.schedule` `["every","ART_SPAWN_EVERY","spawnArtifact"]`, state `artRoom` (floor + piles < `ART_ON_MAP`);
  - spawn row `cell.kind` → `"artifact"`;
  - interaction `enterCell hero artifact` → `takeArtifact`;
  - hook `onHeroDie` → `scatterPack`;
  - hooks `onReset` / `onOwned` → `clearFloor` (the pack is kept, §6.12).
- Modify: `src/config/maps.json`: rename the pickup kind `bomb` → `artifact`. Update `pickupSets`.
- Modify: `src/config/cells.json` if it names `bomb`.
- Test: `test-b0/artifacts-floor.test.mjs`

**Interfaces:**
- Produces:
  - `spawnArtifact(w)`: `pickType(CATALOG, w.rnd)`, then `placePickup`. The new pile is `{key, type, count: row.count ?? 1, ...fresh}`.
  - `takeArtifact(w, h, key)`: `addTo`. If something is left over, the pile stays with the leftover count. Otherwise the pile is removed.
  - `scatterPack(w, h)`:
    - It runs a breadth-first search from the death cell over hero-open cells.
    - Free means: no wall, no portal, no pile, no mission package.
    - It takes the first N free cells (N = the pack length), shuffles them with `w.rnd()` (Fisher–Yates), and puts one pile per slot.
    - It empties the pack and sets `sel` to 0.
  - `clearFloor(w)`.

- [ ] **Step 1: Write the failing tests**
  - `spawns on schedule up to onMap`.
  - `spawn is seeded`: two worlds with the same seed have equal floors.
  - `pickup adds to pack`.
  - `full pack leaves remainder on floor`.
  - `same-tick pickup goes to lower index` (Review Focus 2).
  - `death scatters every slot` (with shield hp and speed `left` kept on the piles).
  - `scatter widens and never overlaps` (Review Focus 3): a dead end with 1 free cell and 4 slots → 4 distinct cells.
  - `rescue keeps the pack`.
  - `reset clears floor keeps pack`.
  - `piles count toward onMap`.
- [ ] **Step 2: Run them and check they fail.**
- [ ] **Step 3: Implement `floor.js` and the rows.**
- [ ] **Step 4: Run `node test-b0/artifacts-floor.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Commit** with message `artifacts T8: spawn, pickup, death scatter`.

### Task 9: Relay commands and pack reports (page side)

**Files:**
- Create: `src/plugins/artifacts/relay-cmds.js`. It moves the `kit` / `give` command code out of `src/plugins/mission/index.js:175-230`, written for the pack.
- Modify: `src/plugins/mission/index.js`:
  - remove the `setPaid` / `addPaid` import and the bomb fields;
  - `kit` keeps only `rescue`, and the artifacts plugin's own `kit` cmd reads `pack` and `hp`.
  - Command ids are unchanged on the wire (`kit`, `give`). Each plugin reads its own fields, in plugin order.
- Modify: `src/ports/net.js`: `sendReport` documents the kind `pack`.
- Test: `test-b0/artifacts-relay.test.mjs`

**Interfaces:**
- Produces:
  - Command `kit{seat, pack: Slot[], hp, rescue}`. It sets the pack absolutely, after the in-world check: unknown types dropped, counts clamped to `max`, `left`/`hp` clamped to full, slot order kept. It sets `h.hp = clamp(hp, 1, HERO_HP_MAX)` (a missing hp means `HERO_HP`) and `sel = 0`.
  - Command `give{seat, type, count}`: a shop purchase, through `addTo`. A leftover reports `capped` as today.
  - Report `{k:"pack", seat, pack, hp}`. It is pushed to `w.reports` once per tick per hero whose pack, `sel`-independent content or hp changed this tick. Compare a per-hero `sumOf(pack)+hp` with the last report's.
    - *Builder's call recorded here:* reports carry the absolute pack, so the relay's agreed set is idempotent.
  - The kinds `spent` and `capped` with `item:"bomb"` are no longer sent for bombs. `rescue` still uses `spent`.

- [ ] **Step 1: Write the failing tests**
  - `kit sets pack and hp`.
  - `kit pack is clamped in-world` (Review Focus 4): an unknown type is dropped, `count` 99 becomes 10, shield `hp` 99 becomes 5.
  - `give adds bombs`.
  - `pack report on pickup, use, death`: exactly one report per change tick.
  - `no report when nothing changed`.
  - `rescue still spent`.
- [ ] **Step 2: Run them and check they fail.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run `node test-b0/artifacts-relay.test.mjs` and `node test-b0/mission*.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Commit** with message `artifacts T9: kit/give carry the pack; pack reports`.

### Task 10: Relay — KitBook, shop, pack check, record upgrade

**Files:**
- Create: `server/mission/pack-check.cjs`.
- Modify:
  - `server/mission/shop-items.cjs`: ITEMS is built from the catalog. Every type with `price` becomes item `{field:"pack", type, price}`; `rescue` stays.
    - `ZERO_KIT = {pack: [], hp: HERO_HP, rescue: 0}`.
  - `server/mission/shop.cjs`: no hard-coded `bomb`. Prices and maxes come from ITEMS.
  - `server/mission/kit-book.cjs`:
    - kits are `{pack, hp, rescue}`;
    - an agreed `pack` report sets `pack` and `hp` absolutely, after `checkPack`;
    - a seat death report (`pack: []`) is just a pack report;
    - `isEmpty` is updated.
  - `server/mission/mission-reports.cjs:22`: KINDS adds `"pack"`.
  - `server/world/record-upgrade.cjs` and the room-sleep snapshot upgrade:
    - snapshots with `SNAP_V 2` get `bombs.stock + paid` → `pack[id] = [{type:"bombs", count: min(10, stock+paid)}]`;
    - `bombBox` keys become floor piles of 3 bombs;
    - heroes get `hp: 5`;
    - `SNAP_V` becomes 3.
    - Stored kits with `bombs: n` become `pack: [{type:"bombs", count:n}]`.
  - `src/core/sim.js` `restore`: the same snapshot upgrade runs in the browser **before** the `SNAP_V` check (spec §6.11). Put the pure rule in one shared ES module (`src/plugins/artifacts/upgrade.js`) that the relay loads through `import()`.
- Test: `test-b0/relay-pack.test.mjs`, `test-b0/record-upgrade-artifacts.test.mjs`

**Interfaces:**
- Consumes: `loadCatalog` (Task 1). Load it via a dynamic `import()` from the `.cjs` side, the same way the relay already loads `numbers.js`. Grep `relay-numbers.cjs` for the pattern.
- Produces: `checkPack(cat, pack, hp) -> {pack, hp}`, the same rules as the in-world check in Task 9. Share them: export the pure rule from `catalog.js` as `cleanPack(cat, pack, hp)`, and have both sides call it.

- [ ] **Step 1: Write the failing tests**
  - `pack check strips and clamps` (Review Focus 4).
  - `agreed pack report sets kit`.
  - `dissent leaves kit`.
  - `shop sells priced types only`: a `jump` purchase is refused, a `bomb` purchase succeeds.
  - `shop bomb goes to pack`.
  - `kit stamp on join carries pack and hp`.
  - `old record upgrades`: a fixture `SNAP_V 2` snapshot with stock 1, paid 2 and one box → pack bombs 3, one floor pile, hero hp 5; and `restore` accepts it.
  - `old kit upgrades`.
- [ ] **Step 2: Run them and check they fail.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run both test files and `node test-b0/kit*.test.mjs test-b0/shop*.test.mjs`.** Expected: PASS.
- [ ] **Step 5: Commit** with message `artifacts T10: relay keeps the pack; shop sells artifacts; old records upgrade`.

### Task 11: View, HUD, drawings, texts

**Files:**
- Create: `src/plugins/artifacts/view.js`.
  - It provides `viewData(w, heroId) -> {pack: [{type, icon, count, left, full, hp}], sel, hp, hpMax, floor: [{x, y, sprite}], jumps: [...]}`.
  - The jump arc data is a stateless last-tick note, not in any hash: `w.artFx`, listed with the fields kept outside the hash.
- Create: `src/adapters/assets-pixelnight/artifacts.js`.
  - It is a `DRAW = {bomb, bombBox, shield, boots, bolt, spring, heart, box}` table, `fn(ctx, x, y, size, theme)`.
  - It draws in code, in the Pixel Night style (see `theme.js`).
  - An unknown name uses `box`.
- Modify: `src/adapters/render-canvas2d/draw.js`. Draw:
  - floor piles by sprite;
  - a halo around a hero whose selected slot is a shield;
  - a 6-frame arc on a jump.
- Modify: `src/adapters/hud-dom/hud.js` and the page HTML.
  - Add a `#pack` strip, built from a `<template>` in HTML: an icon canvas, a count and a time bar.
  - Add a `#hp` row of hearts.
  - The selected slot gets class `sel`.
  - A tap or click on `#pack` emits `{k:"next"}`.
  - Remove the `hud.bombs` line.
- Modify: `src/lang/en.js` and `bg.js`.
  - Add `art.bombs`, `art.shield`, `art.speed`, `art.dash`, `art.jump`, `art.life`, `hud.hp`, `hud.pack`.
  - `shop.bomb` stays.
  - `admin.maps.key.bombs` becomes the artifact key text.
- Test: `test-b0/artifacts-view.test.mjs` (port `bombs-view.test.mjs`)

- [ ] **Step 1: Write the failing tests**
  - `viewData lists pack with sel and time`.
  - `every catalog icon and sprite has a drawing or falls back`.
  - `every type has en and bg text`.
  - `hud renders pack from template` (the jsdom-free fake DOM the other HUD tests use; copy its fixture).
- [ ] **Step 2: Run them and check they fail.**
- [ ] **Step 3: Implement it.**
- [ ] **Step 4: Run** `node test-b0/artifacts-view.test.mjs test-b0/app-smoke.test.mjs test-b0/render*.test.mjs`. Expected: PASS.
- [ ] **Step 5: Check it by eye.** Start the page through `deploy/dev-up.sh` on test ports, not 8766/8776. Pick up each artifact, then use and switch each one.
- [ ] **Step 6: Commit** with message `artifacts T11: pack HUD, hearts, Pixel Night drawings, texts`.

### Task 12: Determinism and the full check

**Files:**
- Test: `test-b0/artifacts-lockstep.test.mjs`
- Re-record: the goldens and the rules number, by the same commands the economy work used (see `docs/superpowers/specs/2026-11-21-economy-report.md`, "Проверки").

- [ ] **Step 1: Write the test**
  - `two worlds agree`: two worlds with the same seed and the same intent script reach the same `wireHash()` every tick. The script covers: pick up, next, use jump, select speed, drop a bomb, die and scatter, pick up again.
- [ ] **Step 2: Run** `node test-b0/artifacts-lockstep.test.mjs`. Expected: PASS.
- [ ] **Step 3: Re-record the goldens and the rules number.** Check that the diff touches only what artifacts changed.
- [ ] **Step 4: Run every unit test.** Run `for f in test-b0/*.test.mjs; do node $f >/dev/null 2>&1 || echo FAIL $f; done`. Expected: no FAIL.
- [ ] **Step 5: Run the full check.** Run `PAC_DEBUG_OPEN=1 zsh _v9-work/checkall.sh`. Expected: everything green.
- [ ] **Step 6: Run the 4-tab network check.** Run `~/.hermes/hermes-agent/venv/bin/python3 -I test-lan4.py`. Expected: green.
- [ ] **Step 7: Write the owner report.** Create `docs/superpowers/specs/2026-11-22-artifacts-report.md` in plain Bulgarian. Say what was built, the test counts, what the owner must restart, and the calls made.
- [ ] **Step 8: Commit** with message `artifacts T12: lockstep test, goldens, report`.
