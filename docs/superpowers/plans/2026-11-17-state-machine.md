# Машина на състоянията (таблици-слоеве) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Цялото решаващо поведение на ядрото (скорост, допир, блокиране, поведение на духове, таймери, поява, цели, места, живот/намерение, видимост, лоби) се описва от таблици-слоеве, четени по път `layer[state]?.[object]?.[property]`. Контролерите само движат и изпращат събития. `decide.js` и `rules/table.js` изчезват.

**Architecture:** Подход A от спеката. Първо двигател: зареждач, проверка, регистър на методи, извличане на състояния, търсене по път с `"*"` и фиксиран ред на измеренията. После контролери: движение на герой и на дух, които изпращат `collide/enterCell/hitWall/atCenter`, и контролер на посоката на духа. После миграция слой по слой. Всяка задача трие стария код, който заменя, и завършва със зелени тестове. Състоянията се изчисляват, не се пазят: няма нови полета, снимката и мрежата не се променят.

**Tech Stack:** Node ESM (`src/core`), `node --test`, JSON таблици в `src/config/layers/`, числа в `src/config/config.json` + `src/config/numbers.js`, Playwright проверки през `_v9-work/pw.py`, golden през `tools/golden/`.

**Spec:** `docs/superpowers/specs/2026-11-17-state-machine-design.md`. Седемте решения в „Решения след проверката“ са задължителни. При спор спеката печели над този план.

---

## Global Constraints

- **Никога `git push`.** Само локални commit-и, по един на задача.
- Не се пипат `pacman-core.js`, `multiplayer-hotjoin/` и нищо, чието име започва с `_` (например `_v9-work/`). `_v9-work/checkall.sh` само се пуска, не се променя.
- Сървърите на `:8766` и `:8776` не се рестартират и не се пипат. Ако се смени `sessionHash`, собственикът рестартира `:8776` сам. Това се отбелязва в ръководството, не се прави.
- Без `localStorage`, `sessionStorage` и бисквитки.
- Без HTML в JS.
- Без вложени `if`. Изборът става с таблици с функции, `switch` или слоевете.
- Текстовете за играча са на английски през езиковите файлове. Ядрото дава ключове, не текст.
- Всички числа живеят в `config.json` + `numbers.js`. Число в JS или в слой е грешка. Слоевете назовават числа само по пътя им в конфигурацията.
- Не се сменя код или тест само за да стане червеното зелено. Тест се заменя само когато спеката сменя поведението, и тогава се назовава в задачата.
- `src/ports/` и `src/adapters/` не се променят. Изключение е изгледът, ако чете преименувано поле; в този план нищо не се преименува.
- Детерминизъм:
  - само цели числа; коефициентите стават ‰ при зареждане;
  - редът на събитията е фиксиран: герои, после духове, после сблъсъци;
  - тегленията от `rnd` остават в днешния ред, освен където спеката сменя поведението, и това е назовано в задачата.
- Бърза проверка след всяка задача: `node --test test-b0/` → `fail 0`.
- `zsh _v9-work/checkall.sh` трябва да е **без нови червени**. Познатите червени са `probe-take-seat`, `probe-reseat`, `probe-scope`, `probe-seatpick` и `test-conquest-net`. Нищо друго не бива да почервенее.
- `src/core/layers/` (мрежовите слоеве на снимката) **не е** това. Слоевете-таблици живеят в `src/config/layers/`, а двигателят в `src/core/machine/`.

## Review Focus

1. **Редът на тегленията от `rnd` се разминава тихо.** Пример: контролерът на посоката тегли преди проверката за fright. Тест: `rnd order: classic ghost wander draws same sequence as pre-migration trace` в Задача 4 и `golden-new: replay hashes stable twice` в Задача 18.
2. **Пропуск при търсенето с `"*"`.** Конкретният ключ трябва да бие `"*"` на всяко ниво и редът на измеренията е mode → rel → shield → aState → bState → tpl. Тест: `lookup: specific beats * at every level, dim order fixed` в Задача 1 и таблицата по двойки `interaction parity: every old row result reproduced` в Задача 6.
3. **Умножението на скоростите губи точност или зависи от реда.** Тест: `speed: fright×hunt = 761*850/1000 ‰, order-independent` в Задача 5.
4. **Контролер започва да решава, тоест знае име на състояние или чете таблица.** Тест: `boundary: controllers import no table/layer/machine and name no state` в Задача 3, затегнат в Задача 16.
5. **`sessionHash` не хваща промяна на число или ред в слой**, така че двама играчи с различни правила се срещат. Тест: `sessionHash changes when one number or one layer leaf changes` в Задача 17.

---

## Подредба на файловете (решение)

| Път | Отговорност |
|---|---|
| `src/core/machine/loader.js` | Събира слоеве от `src/config/layers/*.json` и плъгини и ги проверява. Превръща аргументите (пътища в конфигурацията) в числа през `numbers.js`. |
| `src/core/machine/methods.js` | Регистър на методите: `set, mul, add, step, killHero, eatDot, eatGhost, block, pass, teleport…` |
| `src/core/machine/states.js` | Регистър на проверките (`checks`) и `deriveStates(world, obj, layer)`. |
| `src/core/machine/lookup.js` | `walk(layer, states, obj, prop)` и `match(table, keys, dims)` с `"*"` и фиксиран ред. |
| `src/core/machine/machine.js` | `createMachine(bundle, numbers)` дава `value(...)`, `fire(event, a, b)` и `hash`. |
| `src/core/controllers/hero-move.js` | Движение на герой: бюджет от `{pace,k}`, изпраща събития. |
| `src/core/controllers/ghost-move.js` | Движение на дух: същото. |
| `src/core/controllers/ghost-steer.js` | Посока на дух към целева клетка. Целта идва от слоя `ghostBehavior`. |
| `src/config/layers/*.json` | По един файл на слой: `states, speed, interaction, movement, ghostBehavior, timers, spawn, goals, seats, lifecycle, visibility, lobby`. |
| `src/config/layers/methods.md` | **Не се създава.** Описанието на методите е в коментарите на `methods.js`. |

**Как плъгинът допринася (решение):** плъгинът изнася `layers: { <layer>: {entries…} }`, `methods: { name: fn }` и `checks: { name: fn }`. `loadPlugins` слива слоевете по ключ: плъгин не може да презапише лист на база или на друг плъгин, тоест дублиран лист е грешка при зареждане. Методите и проверките се регистрират с проверка за дубли. **Решаващите куки изчезват:** `ghostTarget, ghostSpeed, ghostOrder, noFright, winCheck, kindAt, energReserved, ghostTags`. Остават само куки за живот и данни, които не решават: `onCreate, onReset, legacyHash, onOwned, onEnterOwned, onTplSet, onHeroDie`. Пазачът в Задача 16 проверява списъка.

**Скоростта е двойка `{pace, k}` (решение):**
- `pace` е ms на клетка;
- `k` е множител в ‰;
- `set` и `step` пипат само `pace`, а `mul` пипа само `k`, затова редът на методите не влияе на резултата.

Бюджетът на героя е `floor(SUB_MS*SCALE/pace)*k/1000`. При `k=1000` това е бит в бит днешният път без енерджайзер.

---

### Task 1: Двигател — зареждач, проверка, методи, търсене

**Files:**
- Create: `src/core/machine/loader.js`, `src/core/machine/methods.js`, `src/core/machine/lookup.js`, `src/core/machine/machine.js`
- Test: `test-b0/machine-engine.test.mjs`

**Interfaces:**
- Consumes: `NUMBERS`, `DEFAULTS` from `src/config/numbers.js`; `fnv1a`, `canon` from `src/core/hash.js`
- Produces:
  - `loadLayers(sources: Array<{id, layers}>, numbers: Record<string,number>, registry: {methods, checks}) → {layers, hash}`, който хвърля `Error("layer <l>: unknown method <m>")`, `"unknown state <s>"` и `"unknown number <path>"`;
  - `createMethods() → {register(name, fn), has(name), get(name)}`;
  - `walk(layer, activeStates: string[], obj: string, prop: string) → Array<[method, ...args]>`, което дава `default` и после методите на активните състояния в реда на ключовете в слоя;
  - `match(table, keys: Record<string,string>, dims: string[]) → leaf|undefined`, при което на всяко ниво конкретният ключ се пробва преди `"*"`;
  - `INTERACTION_DIMS = ["mode","rel","shield","aState","bState","tpl"]`;
  - `createMachine({layers, methods, checks}, numbers) → {value(layer,obj,prop,world,subject,seed), fire(event,a,b,world,ctx), hash}`.

- [ ] **Step 1: Напиши падащите тестове** в `test-b0/machine-engine.test.mjs`:
  - `loader: unknown method is a clear error`: `assert.throws(() => loadLayers([{id:"t",layers:{speed:{default:{hero:{pace:[["nope"]]}}}}}],…), /unknown method nope/)`
  - `loader: unknown number path is a clear error`: `/unknown number ghosts\.speed\.nope/`
  - `loader: unknown state key is a clear error`: `/unknown state zzz/`
  - `loader: coefficient args become ‰ ints at load`: аргументът `ghosts.frightened.speed` дава `761`, `Number.isInteger`
  - `walk: default first, then active states in layer key order`: при слой `{default:…, frightened:…, onDot:…}` и активни `["onDot","frightened"]` резултатът е `[default, frightened, onDot]`
  - `lookup: specific beats * at every level, dim order fixed`: за всяко ниво от 0 до 5 таблица с конкретен лист и с `"*"` дава конкретния; при липса дава `"*"`; при липса и на двата `undefined`
  - `lookup: earlier dim wins over later dim` (mode-specific + `*` срещу mode `*` + rel-specific → mode-specific)
  - `machine.hash: canonical, key-order independent`
- [ ] **Step 2: Пусни и виж, че падат.** `node --test test-b0/machine-engine.test.mjs` → `ERR_MODULE_NOT_FOUND` / `fail 8`
- [ ] **Step 3: Направи сигнатурите** по Interfaces. Без вложени `if`: зареждачът проверява чрез таблица `CHECKS = {method, state, number}`.
- [ ] **Step 4: Пусни.** `node --test test-b0/machine-engine.test.mjs` → `pass 8, fail 0`; `node --test test-b0/` → `fail 0`
- [ ] **Step 5: Commit**
```
git add src/core/machine test-b0/machine-engine.test.mjs
git commit -m "Машина: зареждач, проверка, методи и търсене със „*“

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Task 2: Извличане на състояния (слой `states`)

**Files:**
- Create: `src/core/machine/states.js`, `src/config/layers/states.json`
- Test: `test-b0/machine-states.test.mjs`

**Interfaces:**
- Consumes: `createMachine` (Task 1)
- Produces:
  - `createChecks() → {register(name, fn(world, obj) → bool), has}`;
  - `deriveStates(statesLayer, checks, world, obj) → string[]`, където `"!x"` е отрицание и всички условия на реда трябва да са верни;
  - базови проверки, четящи днешни полета:
    - `worldFright` (днешното `w.frt`), `cellHasDot`, `eaten`, `alive`, `heroPow` (pow > 0);
    - `tplHunt` (тип на шаблона `ghost.hunt`), `hasOrder`, `rushNear`;
    - `ownedMode`, `conqueredOwn`, `shieldOn`, `modeConquest`.

`states.json` (база):
```json
{ "frightened": ["worldFright","!eaten"], "eyes": ["eaten"],
  "onDot": ["cellHasDot","!frightened"], "powered": ["heroPow"],
  "ordered": ["hasOrder"], "hunt": ["tplHunt","!ordered","!rush"],
  "rush": ["rushNear","!ordered"] }
```

- [ ] **Step 1: Тестове:**
  - `states: onDot inactive while frightened`
  - `states: hunt inactive when ordered`
  - `states: rush inactive when ordered`
  - `states: negation !x`
  - `states: no new fields: Object.keys(world snapshot) unchanged after derive`: сравни `w.snapshot()` преди и след
  - `states: unknown check in states.json throws at load`
- [ ] **Step 2:** `node --test test-b0/machine-states.test.mjs` → `fail 6`
- [ ] **Step 3:** Направи `createChecks`, `deriveStates` и базовите проверки. Проверките са чисти функции, четат само.
- [ ] **Step 4:** `node --test test-b0/machine-states.test.mjs` → `pass 6`; `node --test test-b0/` → `fail 0`
- [ ] **Step 5: Commit** `"Машина: изчислени състояния от слоя states, без нови полета"` + `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

### Task 3: Контролери за движение (герой и дух) + пазачи на границата

**Files:**
- Create: `src/core/controllers/hero-move.js`, `src/core/controllers/ghost-move.js`
- Modify: `src/core/sim.js`. `advance()` се изнася тук и `sim.js` го вика. Решенията (`decideHero`, `heroWall`, `ghostWall`) засега остават в `sim.js` като слушатели.
- Test: `test-b0/controllers-move.test.mjs`, `test-b0/boundary.test.mjs`

**Interfaces:**
- Produces:
  - `moveHero(m, budget:int, maze, emit(event, payload)) → void`, който изпраща `atCenter`, `enterCell`, `hitWall`;
  - `moveGhost(g, budget:int, maze, emit) → void`, който изпраща същите;
  - `heroBudget({pace,k}) = (floor(SUB_MS*SCALE/pace)*k/1000)|0`;
  - `ghostBudget({pace,k}) = (floor(SUB_MS*SCALE*1000/pace)*k/1000000)|0`;
  - `EVENTS = ["collide","enterCell","hitWall","atCenter"]` в `src/core/machine/events.js`.

`collide` се изпраща от `killCheck` в Task 6, не от контролера.

- [ ] **Step 1: Тестове:**
  - `hero-move: emits atCenter then enterCell in that order on a straight run`
  - `hero-move: emits hitWall and stops at wall`
  - `heroBudget: pace 520 k 1000 equals today's (5000/520|0) per substep`
  - `ghost-move: same event order as hero`
  - `boundary: controllers import no table/layer/machine and name no state`: прочети текста на `src/core/controllers/*.js`; `assert.doesNotMatch(src, /machine\/|config\/layers|decide\.js|rules\//)` за импортите; `assert.doesNotMatch(src, /\b(frightened|powered|owned|onDot|hunt|rush|eyes|shield)\b/)`
  - `boundary: core imports nothing from src/adapters or src/ports`: всички `src/core/**/*.js`
- [ ] **Step 2:** `node --test test-b0/controllers-move.test.mjs test-b0/boundary.test.mjs` → падат
- [ ] **Step 3:** Изнеси `advance` (почивка, guard 64, решение в центъра, спиране в стена, trace) в двата контролера. `sim.js` абонира днешните решения върху `emit`. Поведението не се променя.
- [ ] **Step 4:** `node --test test-b0/` → `fail 0`; `node --test test-b0/golden-new.test.mjs` → `pass` (същите хешове, защото нищо не се сменя)
- [ ] **Step 5: Commit** `"Контролери: движение на герой и дух изпращат събития; пазачи на границата"` + Co-Authored-By

### Task 4: Контролер на посоката на духа

**Files:**
- Create: `src/core/controllers/ghost-steer.js`
- Modify: `src/core/sim.js`. Изнасят се `steerTo`, `bfsField`, `fleePick` и `walkTo`. Изборът „гони/бягай/скитай“ остава в `sim.js` до Task 8.
- Test: `test-b0/controllers-steer.test.mjs`

**Interfaces:**
- Produces:
  - `steerToward(g, target:{x,y}|null, maze, rnd, depth:int) → dir`;
  - `steerAway(g, from:{x,y}, maze, depth:int) → dir`;
  - `wander(g, maze, rnd) → dir`.

`depth` идва като аргумент. Числото 24 се мести в `ghosts.default.searchDepth` (`SEARCH_DEPTH`).

- [ ] **Step 1: Тестове:**
  - `steer: toward picks first BFS step`
  - `steer: away picks max-distance, 99 for unreachable`
  - `rnd order: classic ghost wander draws same sequence as pre-migration trace`: запиши `rnd` извикванията за 300 тика сценарий `cl-gen-1` преди промяната (фикстура `test-b0/fixtures/rnd-trace-cl-gen-1.json`, записана в Step 1 от старото `sim.js`) и сравни
  - `numbers: SEARCH_DEPTH default 24`
- [ ] **Step 2:** `node --test test-b0/controllers-steer.test.mjs` → падат
- [ ] **Step 3:** Изнеси функциите. Добави `SEARCH_DEPTH` в `config.json` и `numbers.js`.
- [ ] **Step 4:** `node --test test-b0/` → `fail 0`; golden-new → `pass`
- [ ] **Step 5: Commit** `"Контролер на посоката на духа; дълбочината на търсене в config"` + Co-Authored-By

### Task 5: Слой `speed` + край на замръзването + нови числа (поведението се сменя)

**Files:**
- Create: `src/config/layers/speed.json`
- Modify:
  - `src/core/sim.js`: махни `if (!anyMoving) return;`. Замръзването при „няма жив герой“ и при „не е в игра“ остава. Махни `w.ct`-формулата и `gspd`/`HPOW`/`HUNT_GSPD`/`RUSH_GSPD` клоновете.
  - `src/config/config.json`, `src/config/numbers.js`
  - `src/plugins/ghost-hunt/index.js`, `src/plugins/ghost-mods/index.js`: махни куката `ghostSpeed` и добави `layers.speed`
- Test: `test-b0/layer-speed.test.mjs`

**Interfaces:**
- Produces:
  - `machine.value("speed", "hero"|"ghost", "pace", world, subject) → {pace:int, k:int}`;
  - методите `set(pace)`, `step(sectionPath)` (чете `every/by/min` от секцията, `pace -= floor(progress/every)*by`, долна граница `min`) и `mul(k‰)`.

`speed.json`:
```json
{ "default":    { "hero":  { "pace": [["set","hero.speed.base"],["step","hero.speed.progress"]] },
                  "ghost": { "pace": [["set","ghosts.speed.base"],["step","ghosts.speed.progress"]] } },
  "powered":    { "hero":  { "pace": [["mul","hero.powerSpeed"]] } },
  "frightened": { "ghost": { "pace": [["mul","ghosts.frightened.speed"]] } },
  "onDot":      { "ghost": { "pace": [["mul","ghosts.onDot.speed"]] } },
  "hunt":       { "ghost": { "pace": [["mul","ghosts.hunt.speed"]] } },
  "rush":       { "ghost": { "pace": [["mul","ghosts.rush.speed"]] } } }
```

**Числа:**
- `hero.speed {base:520, progress:{every:40, by:11, min:330}}`;
- `ghosts.speed {base:565, progress:{every:40, by:12, min:359}}` — **Ruling (controller): преди Step 1 измери днешната РЕАЛНА крачка на духа (ms/клетка, на старото ядро, без fright/точки) при progress 0 и при пода; ако се различава от 565/359 (закръглянето дава ~604), сложи измерените числа в `base`/`min` и `by` така, че пак да е на всеки 40 точки, и обнови тестовете по-долу и спецификацията (Решение 4). Целта е „колкото днес“, не числото 565.**;
- `ghosts.frightened.speed 76.1`, `ghosts.onDot.speed 54.3`, `ghosts.hunt.speed 85`, `ghosts.rush.speed 130`. Те стават ‰ с нов конвертор `pctMil`, който не зависи от `ghosts.default.speed`.
- `ghosts.default.speed` (92) и `GSPD` се махат.
- `progress` и за двамата е `dots0 − dots.size`.
- `w.ct` остава в снимката (слой `effects`) и се пише с pace на героя, без ново поле.

**Тестове, които кодират старата връзка „духът следва героя“, се заменят (по файл):**
- `test-b0/ghost-hooks.test.mjs`: „ghostSpeed 500: about half the ground…“, `HOOKS includes ghostSpeed`, шпионските плъгини за `ghostSpeed`, съотношението `HUNT_GSPD` (~р. 383), `DEFAULTS.HUNT_GSPD 850`
- `test-b0/ghost-hunt.test.mjs:147`: „HUNT_GSPD 1000 covers more ground than the default 850“
- `test-b0/ghost-mods.test.mjs`: проверките на `GM.hooks.ghostSpeed` (214–262), съотношението (294), „numbers: RUSH_RANGE and RUSH_GSPD“ (307–317)
- `test-b0/numbers-world.test.mjs`: „GSPD override makes ghosts faster“ (54), `GSPD_FRT`/`HPOW` (201), `GSPD_DOT` (207), `MAXSPD` (306), `w.ct 330` (326, 359)
- `test-b0/numbers-relay.test.mjs`: `worldOpts {numbers:{GSPD:1000}}` (125, 142, 188–235); там идва `GHOST_PACE`
- `test-b0/numbers.test.mjs`: записите за `GSPD`/`ghostSpeedPct`
- `test-b0/siege-ghosts.test.mjs`, `test-b0/ghost-ambush.test.mjs`: проверките за относителна скорост
- В корена: `test-conquest.js`, `test-pacman.js`, `test-hydrate.js`. Само проверките за скорост и замръзване. Те не са в `test-b0/` и се пускат през checkall.

- [ ] **Step 1: Нови тестове** в `layer-speed.test.mjs`:
  - `speed: ghost base pace 565 at progress 0`
  - `speed: ghost pace steps 12 every 40 dots down to 359`: при progress 0/40/80/1000 → 565/553/541/359
  - `speed: hero pace 520→330 shape unchanged`
  - `speed: fright×hunt = 761*850/1000 ‰, order-independent`: `k===646` при двата реда на ключовете
  - `speed: onDot inactive during fright`: `k===761`, не `761*543/1000`
  - `speed: hunt/rush inactive when ordered`: `k===1000`
  - `speed: ghost moves while no hero moves (no-freeze)`: 40 тика без вход, позицията на духа се сменя
  - `speed: still frozen when no hero alive / not in play`
  - `speed: ghost speed independent of hero power`: k на духа е еднакъв при pow>0 и pow=0 без fright
- [ ] **Step 2:** `node --test test-b0/layer-speed.test.mjs` → падат
- [ ] **Step 3:** Направи методите `set/step/mul`, слоя и вкарването в `substep()`. Изтрий старите тестове от списъка горе и ги замени с еквиваленти върху новите числа (същото намерение: „по-висока стойност → повече път“).
- [ ] **Step 4:** `node --test test-b0/` → `fail 0`. `node --test test-b0/golden-new.test.mjs` **се очаква да почервенее** само по хешовете, защото поведението се сменя по спеката. Пусни `--test-name-pattern coverage`: проверките за покритие остават зелени. Golden се презаписва в Task 18. До тогава `golden-new` се маркира `todo` с причина „re-record in Task 18“, без да се трие.
- [ ] **Step 5: Commit** `"Скорост: слой speed, духът със своя скорост, без замръзване при спрял герой"` + Co-Authored-By

### Task 6: Слой `interaction` (допир и влизане в клетка)

**Files:**
- Create: `src/config/layers/interaction.json`
- Modify:
  - `src/core/sim.js`: `heroTouch`/`ghostTouch` стават `machine.fire("collide", a, b)`, а `w.fire` минава през машината;
  - `src/plugins/siege/index.js`, `src/plugins/towers/index.js`: `rows` стават `layers.interaction`;
  - `src/core/rules/base-rules.js`: действията стават методи в `methods.js`.
- Test: `test-b0/layer-interaction.test.mjs`

**Interfaces:**
- Path: `interaction[event][a][b][mode][rel][shield][aState][bState][tpl]` → `Array<[method, ...args]>`
- Methods: `eatDot(scorePath)`, `eatEnergizer(powPath, scorePath)`, `killHero(on)`, `eatGhost(scorePath)`, `block()`, `pass()`, `startCool()`, `siegeFlag()`, `siegeDotBack()`, `takeTower()`, `enterMaze()`.
- Guards (`heroPowered`, `heroConqueredOwn`) стават състояния `powered`, `conqueredOwn`, а `prio` изчезва.
- Числа: точките 10/100/150 → `score.dot`, `score.energizer`, `score.ghost` (`SCORE_DOT`, `SCORE_ENERG`, `SCORE_GHOST`).

- [ ] **Step 1: Тестове:**
  - `interaction parity: every old row result reproduced`: таблица по двойки, по ред за всеки ред от `base-rules.json`, `siege.json`, `towers.json`, със същия контекст. Ред от нея: `ghostKillsHero`, `heroEatsGhost` (powered + fright), `frightPass`, `eyesPass`, `ownedTouchOwn`, `ownedTouchForeign`, `poweredEatsHero`, `heroBlocks`, `enterPortal`, `siegeTakeTower`, `siegeEatDot`, `ghostKillsForeign`, `foreignPoweredEatsGhost`, `ownBlocksGhost`, `shieldedForeignPassesGhost` и трите реда за щитовете. Очакваните методи и аргументи са равни.
  - `interaction: no prio/guard keys in any layer`
  - `interaction: event order heroes→ghosts→collisions within a substep`: шпионски метод записва реда
  - `numbers: SCORE_DOT 10 SCORE_ENERG 100 SCORE_GHOST 150`
- [ ] **Step 2:** → падат
- [ ] **Step 3:** Превърни редовете. Изтрий `src/config/decisions/base-rules.json`, `siege.json` и `towers.json` (редовете). `rules/table.js` още е внесен от `plugins.js` и се трие в Task 16. Пренапиши `test-b0/base-rules.test.mjs`, `siege-heroes.test.mjs` и `siege-towers.test.mjs` върху машината. Намерението е същото, сменя се само откъде идват.
- [ ] **Step 4:** `node --test test-b0/` → `fail 0`; `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-siege.py` → `PASS`
- [ ] **Step 5: Commit** `"Допир: слой interaction вместо таблицата с prio и guard"` + Co-Authored-By

### Task 7: Слой `movement` (блок и стена)

**Files:**
- Create: `src/config/layers/movement.json`
- Modify: `src/core/sim.js`. `heroesBlock`, `heroWall`, `ghostBlocks`, `ghostWall` и `stepsInto` стават: контролерът изпраща `hitWall`/`atCenter`, а машината дава `block`, `pass` или `reverse`.
- Test: `test-b0/layer-movement.test.mjs`

**Interfaces:**
- Path: `movement[state][hero|ghost][onBlock]` → `[["stop"]]`, `[["reverse"]]` или `[["pass"]]`
- Пробата на копия (`ghostBlocks`) остава като помощна функция в `machine/probe.js`: `probeInteraction(machine, a, b) → leaf`

- [ ] **Step 1: Тестове:**
  - `movement: hero blocked by hero stops`
  - `movement: ghost blocked by own hero reverses`
  - `movement: blocked victim not blocked (killed instead)`
  - `movement: probe does not mutate world` (`snapshot` е равен преди и след)
- [ ] **Step 2–4:** падат → направи → `node --test test-b0/` → `fail 0`
- [ ] **Step 5: Commit** `"Движение: слой movement за блок и стена"` + Co-Authored-By

### Task 8: Слой `ghostBehavior`

**Files:**
- Create: `src/config/layers/ghostBehavior.json`
- Modify:
  - `src/core/sim.js`: изтрий `decideGhost`, `CONTROL`, `SOURCES`, `ghostTarget`, `ghostOrder` и вноса на `compileList`;
  - `src/plugins/ghost-patrol`, `ghost-route`, `ghost-hunt`, `ghost-orders`, `ghost-ambush` (+ `rules.js`, `pincer.js`): куките `ghostTarget`/`ghostOrder` стават методи на цел, а if/do таблиците (`ghost-orders.json`, `ambush.json`, `pincer.json`) стават слоеве;
  - изтрий `src/config/decisions/ghost-control.json`, `ghost-orders.json`, `ambush.json`, `pincer.json`.
- Test: `test-b0/layer-ghost-behavior.test.mjs`

**Interfaces:**
- Path: `ghostBehavior[state][ghost][target]` → `Array<[method,...args]>`. Първият метод, който върне клетка, печели.
- Методи на цел:
  - `orderTarget()`, `templateTarget()`, `walkTarget()` (owned);
  - `chaseNearest(rangePath)`, `fleeFrom()`, `randomPick(chancePath)`, `pickWithDelay(restMinPath, restSpanPath)` (classic);
  - от плъгините: `patrolTarget`, `routeTarget`, `huntIntruder`, `ambushTarget`, `pincerSlot`.
- Състояния: `ordered`, `templated`, `frightened`, `scatter` (`w.sct`), `classic`, `owned`.
- Числа: шансовете 60/85 → `ghosts.default.wanderChance.{dot,open}`. Почивката 500..1199 → `ghosts.default.wanderRest.{min,span}`.
- Редът на тегленията от `rnd` е същият като днешния `decideGhost`: първо проверката за шанс, после изборът, после закъснението.

- [ ] **Step 1: Тестове:**
  - `ghostBehavior: owned order → template → walk precedence`
  - `ghostBehavior: classic fright = random walk`
  - `ghostBehavior: classic scatter = flee`
  - `ghostBehavior: within CHASE_MC = BFS chase`
  - `ghostBehavior: wander chance 60 on dot / 85 elsewhere from numbers`
  - `rnd order: classic ghost wander draws same sequence as pre-migration trace`: фикстурата от Task 4 още трябва да съвпада, защото Task 5 сменя само скоростта, не тегленията. Ако скоростта мести позициите, следата се записва наново **само** за ред и брой на тегленията на решение, не за позиции.
  - Тестовете на плъгините (`ghost-orders.test`, `ghost-ambush.test`, `ghost-patrol*`, `ghost-route*`) се пренаписват върху методи. Намерението е същото.
- [ ] **Step 2–4:** → `node --test test-b0/` → `fail 0`; `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-ghost-types.py` → `PASS`
- [ ] **Step 5: Commit** `"Поведение на духове: слой ghostBehavior вместо куки и if/do таблици"` + Co-Authored-By

### Task 9: Слой `timers`

**Files:**
- Create: `src/config/layers/timers.json`
- Modify: `src/core/sim.js`. Това са `tick()`: зареждането на енерджайзер (`RECHARGE_TICKS`), намаляването на `pow`, `w.sct`, `w.frt`, възкресяването на изядени духове и `coolUntil`. Куката `onTick` на siege, orders и ambush става редове.
- Test: `test-b0/layer-timers.test.mjs`

**Interfaces:**
- Path: `timers[state][world|hero|ghost][tick]` → методи `countdown(field, msPath)`, `every(ticksPath, method)`, `reviveAfter(restPath)`
- Редът в тика е фиксиран и е описан в коментара на `timers.json`: таймери → график на енерджайзерите → вход → подстъпки.

- [ ] **Step 1: Тестове:**
  - `timers: energizer every RECHARGE_TICKS of attempt time`
  - `timers: pow decreases SUB_MS per substep`
  - `timers: scatter window from SCT_PERIOD/SCT_WINDOW`
  - `timers: onTick hook gone (HOOKS has no onTick)`
- [ ] **Step 2–4:** → `fail 0`
- [ ] **Step 5: Commit** `"Таймери: слой timers вместо onTick"` + Co-Authored-By

### Task 10: Слой `spawn`

**Files:**
- Create: `src/config/layers/spawn.json`
- Modify: `src/core/sim.js` (`spawnGhost`, `spawnEnerg`, телепортът на отблъснатия в `killCheck`, `kindAt`, `energReserved`, `ownedSlot`)
- Test: `test-b0/layer-spawn.test.mjs`

**Interfaces:**
- Методи:
  - `spawnAtGsawns()`;
  - `spawnFar(minDistPath, triesPath)`;
  - `spawnRest(minPath, spanPath)`;
  - `teleportFar(minDistPath)`;
  - `placeEnergizer(minDistPath, triesPath)`.
- Числа:
  - 80 опита → `spawn.ghostTries`;
  - 60 опита → `spawn.energizerTries`;
  - разстояния 6/10/14 → `spawn.energizerDist`, `spawn.gsawnDist`, `spawn.farDist`;
  - 350+250 → `spawn.ghostRest.{min,span}`.
- Куките `kindAt` и `energReserved` стават проверки (`checks`) и методи на плъгина.
- `rnd`: същият брой и ред на тегленията на опит.

- [ ] **Step 1: Тестове:**
  - `spawn: far spot ≥ farDist from every hero or fallback after tries`
  - `spawn: energizer respects kindAt and reserved count`
  - `spawn: rnd draws per try unchanged` (броят на извикванията е равен на днешния)
  - `numbers: spawn.* defaults equal old constants`
- [ ] **Step 2–4:** → `fail 0`
- [ ] **Step 5: Commit** `"Поява: слой spawn, разстоянията и опитите в config"` + Co-Authored-By

### Task 11: Слой `goals`

**Files:**
- Create: `src/config/layers/goals.json`
- Modify: `src/core/sim.js` (проверките за победа в `decideHero`, `resolveEnd`); `src/plugins/siege/index.js` (куката `winCheck` става ред)
- Test: `test-b0/layer-goals.test.mjs`

**Interfaces:**
- Path: `goals[state][world][check]` → методи `win(key)`, `over(key)`, `cool()`, `conquered()`.
- Ключовете за текст (`conquest.won`, `classic.allDots`) остават ключове. Английският текст е в езиковите файлове.

- [ ] **Step 1: Тестове:**
  - `goals: classic all dots → win classic.allDots`
  - `goals: conquest all dots + every plugin goal → win conquest.won`
  - `goals: no one alive + cool → cool with coolUntil`
  - `goals: owned mode never ends`
  - `goals: winCheck hook gone`
- [ ] **Step 2–4:** → `fail 0`; `PAC_PAGE=index.html … test-b0/test-b0-owned.py` → `PASS`
- [ ] **Step 5: Commit** `"Цели: слой goals вместо winCheck"` + Co-Authored-By

### Task 12: Слой `seats`

**Files:**
- Create: `src/config/layers/seats.json`
- Modify: `src/core/sim.js` (`applySys`, `SEAT_HOOK`); `src/plugins/siege/index.js` (`onSeatIn/Out/Away/Back`)
- Test: `test-b0/layer-seats.test.mjs`

**Interfaces:**
- Path: `seats[state][hero][in|out|away|back]` → методи `setAlive(bool)`, `setMoving(bool)`, `siegeSeat(kind)`.
- По подразбиране: `alive = in|back`, `moving = false`, точно както днес.

- [ ] **Step 1: Тестове:**
  - `seats: in/back alive, out/away not`
  - `seats: moving false after any seat event`
  - `seats: onSeat* hooks gone`
  - `seats: wireHash unchanged for a seat sequence vs pre-migration fixture`
- [ ] **Step 2–4:** → `fail 0`; `node probe-reseat…` не се пуска поотделно. checkall → без нови червени.
- [ ] **Step 5: Commit** `"Места: слой seats вместо onSeat* куки"` + Co-Authored-By

### Task 13: Слой `lifecycle` / намерение

**Files:**
- Create: `src/config/layers/lifecycle.json`
- Modify: `src/core/sim.js` (`decideHero`: обръщане по `want`, `resumeCheck`, `takeStart`, `resetAttempt`, `enterOwned`, `makeOwned`, `applyCmd`)
- Test: `test-b0/layer-lifecycle.test.mjs`

**Interfaces:**
- Path: `lifecycle[state][hero][atCenter|die|reset|enterOwned]` → методи `turnByWant()`, `stopAtWall()`, `resume()`, `deadTo(target)`, `resetAttempt()`.
- Командите (`PB.cmds`) остават данни. Проверката и прилагането им са методи.

- [ ] **Step 1: Тестове:**
  - `lifecycle: turn by want at center else stop at wall`
  - `lifecycle: resumeCheck restarts a stopped alive hero with want`
  - `lifecycle: reset restores start positions (onReset still runs as data hook)`
  - `lifecycle: decideHero removed from sim.js` (текстът на `sim.js` не съдържа `function decideHero`)
- [ ] **Step 2–4:** → `fail 0`
- [ ] **Step 5: Commit** `"Живот и намерение: слой lifecycle, decideHero изчезва"` + Co-Authored-By

### Task 14: Слой `visibility`

**Files:**
- Create: `src/config/layers/visibility.json`
- Modify: `src/core/visibility.js` (`seeGhost` чете машината); изтрий `src/config/decisions/visibility.json`
- Test: `test-b0/visibility.test.mjs` (пренаписан)

**Interfaces:**
- `seeGhost({owner, place, tags}) → "show"|"hide"` (сигнатурата не се сменя)
- Path: `visibility[state][ghost][maze|minimap]` със състояния `owner`, `stealth`.

- [ ] **Step 1: Тестове:** днешните три случая (`owner→show`, `stealth on minimap→hide`, иначе `show`) за двете `PLACES`, плюс `visibility: no decide.js import`.
- [ ] **Step 2–4:** → `fail 0`
- [ ] **Step 5: Commit** `"Видимост: слой visibility"` + Co-Authored-By

### Task 15: Слой `lobby`

**Files:**
- Create: `src/config/layers/lobby.json`
- Modify: `src/app/lobby/model.js` (ред 21: вносът на `decide.js`; ред 128: `MY_ROOM_TABLE`; ред 152: `decide(...)` става `machine.value("lobby", "room", "mine", …)`); изтрий `src/config/decisions/lobby.json`
- Test: `test-b0/lobby-model.test.mjs` (пренаписан)

**Interfaces:**
- `myRoomState(S, r) → string` (новото име в `model.js`; изходът е същият като днешния `decide(MY_ROOM_TABLE, …)`)

- [ ] **Step 1: Тестове:** всеки днешен случай от `lobby-model.test.mjs` дава същия резултат, плюс `lobby: no decide.js import`.
- [ ] **Step 2–4:** → `fail 0`
- [ ] **Step 5: Commit** `"Лоби: слой lobby"` + Co-Authored-By

### Task 16: Изтриване на старите двигатели + пълни пазачи на границата

**Files:**
- Delete: `src/core/decide.js`, `src/core/rules/table.js`, `src/core/rules/actions.js`, `src/core/rules/base-rules.js`, `test-b0/decide.test.mjs`, `test-b0/table.test.mjs`; празната папка `src/config/decisions/`, ако е празна
- Modify:
  - `src/core/plugins.js`: `HOOKS` остава само `onCreate, onReset, legacyHash, onOwned, onEnterOwned, onTplSet, onHeroDie`; `rows/dims/guards/actions` се махат от сливането;
  - `test-b0/plugins.test.mjs`, `test-b0/numbers.test.mjs` (вносът на `decide.js`)
- Test: `test-b0/boundary.test.mjs` (разширен)

**Interfaces:**
- `loadPlugins(list) → {layers, methods, checks, hooks, kinds, templates, mods, cmds, ids}` (frozen)

- [ ] **Step 1: Тестове** (в `boundary.test.mjs`):
  - `boundary: no deciding plugin hook`: за всеки плъгин в `REGISTRY` ключовете на `hooks` ⊆ разрешения списък; `ghostTarget|ghostSpeed|ghostOrder|noFright|winCheck|kindAt|energReserved|ghostTags|onTick|onSeat*` → грешка
  - `boundary: decide.js and rules/table.js do not exist`
  - `boundary: no file imports decide.js or rules/`
  - `boundary: no numeric literal other than 0/1/-1 in src/config/layers/*.json args`
  - `boundary: controllers import no table/layer/machine and name no state` (от Task 3, вече върху всички контролери)
- [ ] **Step 2:** → падат (файловете още съществуват)
- [ ] **Step 3:** Изтрий файловете и почисти вносовете.
- [ ] **Step 4:** `node --test test-b0/` → `fail 0`; `grep -rn "decide.js\|rules/table" src test-b0` → нищо
- [ ] **Step 5: Commit** `"Изтрити decide.js и rules/table.js; пазачи на границата"` + Co-Authored-By

### Task 17: `sessionHash` върху всички таблици + числата

**Files:**
- Modify: `src/core/plugins.js` (`sessionHash`), `src/core/machine/machine.js` (`hash`)
- Test: `test-b0/plugins.test.mjs` (тестът „sessionHash: uint32, stable, changes with the towers version“ се допълва), `test-b0/relay-b0.test.mjs`, `test-b0/outcome.test.mjs`, `test-b0/net-adapter.test.mjs` (само ако сравняват твърди стойности)

**Interfaces:**
- `sessionHash(bundle, numbers = DEFAULTS) → uint32 = fnv1a(machine.hash + "|" + fnv1a(canon(numbers)) + "|" + ids.join(",") + "|" + sortedCmdKeys)`
- Извикващите: `src/app/main.js:54` (`RULES_HEX`) и `net-server.js:70` (`rulesHexOf`) подават числата на света. Сигнатурата е съвместима, защото `numbers` е по избор.

- [ ] **Step 1: Тестове:**
  - `sessionHash changes when one number or one layer leaf changes`
  - `sessionHash stable across key order of layers and numbers`
  - `sessionHash uint32`
- [ ] **Step 2–4:** → `fail 0`
- [ ] **Step 5: Commit** `"sessionHash покрива целия набор таблици и числата"` + Co-Authored-By

### Task 18: Golden наново, ръководство, пълна проверка

**Files:**
- Modify:
  - `tools/golden/record.cjs`: добави `--core new` (записва от `src/core/index.js`; по подразбиране старото ядро, за да остане доказателството за `pacman-core.js`);
  - `tools/golden/scenarios.cjs`: пресметни наново позицията на `ghostSet` в `cq-cool` (позицията на героя 0 на тик 50 с новото ядро);
  - `test-b0/golden-old.test.mjs`: чете от `golden/old/`;
  - `test-b0/golden-new.test.mjs`: махни `todo` от Task 5;
  - `docs/superpowers/2026-11-17-next-session-guide.md`
- Move: `golden/*.json` → `golden/old/*.json` (без промяна на съдържанието)
- Create: нови `golden/*.json` от новото ядро

- [ ] **Step 1:** `git mv golden/*.json golden/old/` и насочи `golden-old` натам. `node --test test-b0/golden-old.test.mjs` → `pass` (старото ядро срещу старите записи)
- [ ] **Step 2:** Пресметни `cq-cool` (`node tools/golden/record.cjs --core new --probe cq-cool-pos` отпечатва позицията на тик 50). Сложи я в `scenarios.cjs`.
- [ ] **Step 3:** `node tools/golden/record.cjs --core new` → 11 файла в `golden/`
- [ ] **Step 4:** `node --test test-b0/golden-new.test.mjs` → `pass`, включително проверките за покритие:
  - най-добрият дял точки в classic-gen ≥ 0.40;
  - `energEaten ≥ 1`;
  - `ghostsEaten ≥ 1`;
  - `naturalDeaths ≥ 1`.

  Ако покритието падне, това е **находка**, не нещо за поправяне с числа. Спри и докладвай.
- [ ] **Step 5:** Тест `golden-new: replay hashes stable twice`: два последователни записа в паметта са равни.
- [ ] **Step 6: Ръководство.** В `next-session-guide.md`:
  - `golden/` вече не е забранен (спеката го отменя); описано е `golden/old/`;
  - картата на слоевете и папките `src/core/machine/`, `src/core/controllers/`, `src/config/layers/`;
  - бележка, че `sessionHash` е сменен и `:8776` се рестартира от собственика;
  - списък на новите числа.
- [ ] **Step 7: Пълна проверка:**
  - `node --test test-b0/` → `fail 0`
  - `PAC_PAGE=index.html ~/projects/.venvs/playwright/bin/python -I _v9-work/pw.py test-b0/test-ghost-types.py` → `PASS`, същото за `test-siege.py` и `test-b0-owned.py`
  - `zsh _v9-work/checkall.sh` → червени са само познатите пет; **без нови червени**
- [ ] **Step 8: Commit** `"Golden от новото ядро, старите в golden/old; ръководството обновено"` + Co-Authored-By

---

## Self-review

- **Покритие на спеката:**
  - три вида таблици: Задачи 1–2;
  - `"*"` и редът на измеренията: Задача 1;
  - изчислени състояния без нови полета: Задача 2;
  - скорост със свое темпо, умножение и без замръзване: Задача 5;
  - prio и guard изчезват: Задача 6;
  - всички слоеве: Задачи 5–15;
  - lobby и visibility: Задачи 14–15;
  - `decide.js` изтрит: Задача 16;
  - пазачи: Задачи 3 и 16;
  - твърдите числа: Задачи 4, 6, 8, 10;
  - проверка при зареждане: Задача 1;
  - `sessionHash`: Задача 17;
  - golden и ръководство: Задача 18.
- **Без празни стъпки:** всяка задача има тестове с имена, команди и commit.
- **Типове:** `{pace,k}`, `walk`, `match`, `machine.value/fire` се ползват с едни и същи имена от Задача 1 до 18.
- **Review Focus:** всяка от петте точки има тест в задачата, която я притежава.
- **Пропорция:** само сигнатури, пътища в слоевете, имена на тестове и проверки. Няма тела на функции.
