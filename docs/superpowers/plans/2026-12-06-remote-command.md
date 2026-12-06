# Команди към духовете от разстояние — план за изпълнение

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Собственикът избира от световната карта кой свой лабиринт командва, без да напуска мястото си; нападнатите му лабиринти пулсират в червено; кулите със знамената се виждат на всички карти; ЗАЩИТИ изчезва, идва КАРТА и бърз бутон ТРЕВОГА (F).

**Architecture:** Втори, „страничен“ наблюдател в същия таб (`SideCommand`) върти избрания лабиринт като командир и рисува само в картата на панела. Между панела и двата цикъла стои `CommandTarget`: решава кой цикъл захранва панела и накъде отиват заповедите му. Нападенията се броят в `AttackBook` от сигналите `alert` (сървърът вече праща и `n:0` при край на атаката). Световната карта получава код на всеки мой квадрат, рамки и цъкане.

**Tech Stack:** ES модули в браузъра, Canvas 2D, Node `node:test` за единиците, сървър CommonJS (`server/**/*.cjs`).

**Spec:** `docs/superpowers/specs/2026-12-06-remote-command-design.md`

## Global Constraints

- Ядрото (`pacman-core.js`, `src/core/**`) не се пипа.
- Файлове под 300 реда. `src/app/main.js` е 266 реда: новата връзка отива в отделен клас, в main.js се добавят най-много ~10 реда.
- Таблици с функции вместо вложени if. Без HTML в JS: нови бутони и ленти идват от `<template>` в `index.html`.
- Надписите са в `src/lang/en.js` и `src/lang/bg.js` (и двата). Числата са в `src/config/numbers-table.js` + `src/config/config.json`. Цветовете са в палитрата на темата (`loadAssets().get("worldmap")`, `T.tower`).
- Тестове само на единиците: един файл наведнъж, `node --test --test-timeout=20000 test-b0/<file>`.
- Комит само с `git add <файловете>`. Съобщението завършва с `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Без push.
- Без рестарт на релетата :8766/:8776; при нужда от жив сървър: `sh deploy/dev-up.sh` от `~/projects/pacman-conquest`.
- Клавишът за ТРЕВОГА е **F** по подразбиране. Space, A, D, E, R, Enter и стрелките са заети.
- Минаващите (TRANSIT) не палят червената рамка (сървърът вече не ги брои: `seatAttacks`).

## Review Focus

1. **Избраният лабиринт е загубен** (сигнал `lost`), докато панелът го гледа: страничната връзка се затваря, панелът се връща към лабиринта, в който съм (или се скрива). Без грешка. Тест: Task 5.
2. **Героят ми влиза в лабиринта, който панелът вече гледа отстрани:** страничната връзка се затваря и панелът минава на главния цикъл, а не два цикъла пращат заповеди към едни духове. Тест: Task 5.
3. **Страничната връзка е отказана или умира** (заспал лабиринт, непълна история, отказан наблюдател): тя се затваря тихо. Главната игра не отива в менюто, не се отваря „моят лабиринт“ и не се вика `play()`. Тест: Task 4.
4. **F без нападнат лабиринт** не прави нищо и не хвърля грешка. F, докато се пише в поле, се пренебрегва. Тест: Task 6.
5. **`n:0` идва за лабиринт A, докато лентата показва B:** лентата остава за B, рамката на A изгасва. Тест: Task 2.

---

### Task 1: Сървър — тревога с 0 при край на атаката и код на моите квадрати

**Files:**
- Modify: `server/compose/world-side.cjs:72-73` (слушателят на `"defended"`)
- Modify: `server/world/map-knowledge.cjs` (`mapOf`, ~ред 120-130)
- Test: `test-b0/map-knowledge.test.mjs`, `test-b0/transits.test.mjs` (или нов `test-b0/alert-end.test.mjs`, ако съществуващите нямат удобен фикстур)

**Interfaces:**
- Consumes: `conquests.noteOut` вече emit-ва `"defended"` `{cid: r.owner, code: r.code}`, когато няма нападател вътре и в чакане. `events.on("tellCid", (cid, msg) => transits.toCid(cid, msg))`.
- Produces: при `"defended"` собственикът (всичките му сокети) получава `{t:"alert", code, n:0}`. В `mapOf` всеки квадрат с `whose === "mine"` носи `code: rec.code` (`records.recAt(sq).code`). Чужд и празен квадрат: без `code`.

- [ ] **Step 1: Failing tests**
  - `test("the last attacker out tells the owner alert n 0")`: emit `"defended"` `{cid:"O", code:"ABC"}` на сглобения world-side (или на `events` с абониран слушател) → `toCid` вика с `("O", {t:"alert", code:"ABC", n:0})`.
  - `test("my square on the map carries its maze code")`: `mapOf("O", sock)` → квадратът на O има `code === "ABC"`; чуждият квадрат няма `code` (`assert.equal("code" in sq, false)`).
- [ ] **Step 2: Run, expect FAIL** — `node --test --test-timeout=20000 test-b0/map-knowledge.test.mjs`
- [ ] **Step 3: Implement.** В world-side: `events.on("defended", (e) => transits.toCid(e.cid, { t: "alert", code: e.code, n: 0 }))` (ако `"defended"` вече има слушател за статистиката, добави втори, не го сменяй). В `mapOf`: таблица `{mine: (sq) => ({code: rec.code}), foreign: () => ({}), empty: () => ({})}` по `whose`.
- [ ] **Step 4: Run both test files, expect PASS.**
- [ ] **Step 5: Commit** `server: alert n 0 when the siege ends; my squares carry their code`

---

### Task 2: Страницата — книга на нападенията

**Files:**
- Create: `src/app/command/attack-book.js`
- Modify: `src/app/signals.js` (`#alert`, `#lost`)
- Test: `test-b0/attack-book.test.mjs`, `test-b0/signals.test.mjs`

**Interfaces:**
- Produces: `class AttackBook { note(code: string, n: number): void; drop(code: string): void; attacked(code): boolean; codes(): Set<string>; last(): string /* "" when none */; onChange(f: () => void): void }`.
  - `note(code, n>0)` пази броя и прави `code` последно нападнат.
  - `note(code, 0)` го маха. Ако е бил `last()`, `last()` става най-скоро нападнатият от останалите (или `""`).
- `SignalRouter` получава `book` в конструктора (по избор, по подразбиране празна книга).
  - `#alert(m)` вика `book.note(m.code, m.n|0)`.
  - При `n === 0` не показва лентата. Скрива я само ако `alertBar.code() === m.code`.
  - `#lost(m)` вика `book.drop(m.code)`.

- [ ] **Step 1: Failing tests** (`attack-book.test.mjs`):
  - `note("A",2); note("B",1)` → `last()==="B"`, `codes()` има A и B.
  - `note("B",0)` → `last()==="A"`, `attacked("B")===false`.
  - `note("A",0)` → `last()===""`.
  - `onChange` се вика при всяка промяна, не и при `note("Z",0)` за непознат код.
  
  В `signals.test.mjs`:
  - `test("n 0 for A leaves the bar on B")`: лентата е показана за B, идва `{t:"alert",code:"A",n:0}` → `hide` не е викан, `book.attacked("A")===false`.
- [ ] **Step 2: Run each file, expect FAIL.**
- [ ] **Step 3: Implement** `AttackBook` (Map code→{n, at}; `at` е брояч, не часовник) и промените в `SignalRouter`.
- [ ] **Step 4: Run each file, expect PASS.**
- [ ] **Step 5: Commit** `page: AttackBook counts attacks per maze from the alert signal`

---

### Task 3: Световната карта — код, рамки, цъкане

**Files:**
- Modify: `src/app/worldmap/model.js`, `src/app/worldmap/view.js`, `src/app/worldmap/controller.js`, `src/app/worldmap/wiring.js`
- Modify: `src/adapters/render-canvas2d/world-map.js` (рамките)
- Modify: `src/config/numbers-table.js` + `src/config/config.json`:
  - `WORLDMAP_PULSE_MS` (`"worldMap.pulseMs"`, 200–5000, по подразбиране 900);
  - `WORLDMAP_FRAME_PX` (`"worldMap.framePx"`, 1–8, по подразбиране 2).
- Modify: палитрата `worldmap` на темата: `attack` (червено) и `viewing` (ясно различен цвят; изборът е на изпълнителя, напр. бяло или циан).
- Test: `test-b0/worldmap.test.mjs`

**Interfaces:**
- Consumes: `code` на моите квадрати (Task 1); `AttackBook.codes()` (Task 2).
- Produces:
  - `mapModel(msg, goal, marks = {attacked: Set<string>, viewing: string})`. Всяка клетка получава `code` (`""` без код), `attacked: boolean` (само за `fill === "mine"` и `code` в `marks.attacked`) и `viewing: boolean` (`code === marks.viewing`, ненулев).
  - `cellAt(model, cellPx, px, py) -> cell|null` в `model.js`: чиста функция, пиксел на платното → клетка.
  - Контролерът има `o.marks: () => ({attacked, viewing})`, `o.onPick(code)` и `pick(px, py)`. `pick` вика `onPick(cell.code)` само за моя клетка с код; иначе нищо.
  - `WorldMapWiring` приема `marks`, `onPick` и препраща `redraw()` при `book.onChange`.
  - Изгледът слага `click` на платното (мащабира по `getBoundingClientRect`, както `command-panel.js` `onPlanUp`).
  - Докато картата е отворена и има `attacked` клетка, изгледът прерисува на всеки кадър (`requestAnimationFrame`, подаден отвън за тестовете).
  - Пулсът е `alpha = 0.5 + 0.5*sin(2π·t/WORLDMAP_PULSE_MS)`.
  - `paintWorldMap` рисува червена рамка (`palette.attack`, дебелина `WORLDMAP_FRAME_PX`, с alpha) и рамка `palette.viewing`. Ако клетката има и двете, „гледаш“ е отвътре.
  - Горният коментар на controller/view („Read-only“) се сменя.

- [ ] **Step 1: Failing tests** (`worldmap.test.mjs`):
  - `mapModel` с `marks {attacked:{"A"}, viewing:"B"}`: моята клетка с код A има `attacked` true; моята с код B има `viewing` true.
  - Чужда клетка с код A (ако има) → `attacked` false.
  - `cellAt` за пиксел в клетката (2,3) при `cellPx` 10 и bounds x0=1, y0=1 → клетката (2,3). Извън платното → null.
  - Контролер с фалшив view: `pick` на моя клетка → `onPick("A")`; `pick` на чужда или празна → `onPick` не е викан.
  - `paintWorldMap` с фалшив ctx: за `attacked` клетка има `strokeRect` с `strokeStyle === palette.attack`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** по Interfaces.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `worldmap: attacked and viewing frames, a click picks my maze`

---

### Task 4: Страничният командир

**Files:**
- Create: `src/app/command/side-command.js`
- Modify: `src/app/shell.js`. Добави `layoutOf(fetchFn, code) -> Promise<string|null>`. Тя чете картата на стаята по код (същото като `fetchRoomMap` + зареждане на файла, през кеша `layouts`), **без** да сменя текущото `layout` на shell.
- Test: `test-b0/side-command.test.mjs`

**Interfaces:**
- Consumes:
  - `RelayDialer` (`src/app/session/relay-dialer.js`) със свои `onSignal`/`onTransit`/`onMap` no-op. Сигналите идват и по главния сокет, затова не се обработват два пъти.
  - `createLoop` (същите опции като `LoopMaker.room`);
  - `worldMaker` (`src/app/rules.js`) с shell-подобен обект, чийто `mapOpts()` дава `{layout}` на страничния лабиринт;
  - `replayBundle`.
- Produces: `class SideCommand`.
  - Конструктор: `constructor({ dial, layoutOf, makeLoop, onFrame, onGone })`.
    - `dial(code) -> net`: страничен сокет, `watch: true`, `mode: "conquest"`, без `warm`.
    - `makeLoop({net, room, layout, hud, input}) -> loop`.
    - `onFrame(v, info)`: всеки кадър на страничния цикъл. Изпраща се с `info.cmd = true` и `info.commander = true`.
    - `onGone(code)`: страничната връзка се затвори сама (отказ, смърт, край).
  - `open(code): Promise<void>`. Затваря предишната, ако има. После `layoutOf` → `dial` → `makeLoop` → `loop.start()`. Отказ при `start` → `close()` и `onGone(code)`.
  - `close(): void`. Вика `loop.stop()`/`dispose` и `net.leave()`; idempotent.
  - `code(): string` (`""`, когато е затворена).
  - `input`: обект `{onIntent(f), dispose()}`. Чрез него `CommandTarget` подава заповедите на панела към страничния цикъл.
  - Hooks на страничния цикъл:
    - `commander: () => true`;
    - `panelOpen: () => true`;
    - `hidden: () => doc.hidden`;
    - `onDead`/`onEnd`/`onExit`: `close()` + `onGone(code)`;
    - всички останали no-op.
    - **Никога** `play()`, лоби или портал.
  - Render е no-op обект със същите методи като canvas render-а, който `createLoop` вика. Изпълнителят чете `src/app/loop.js`, за да види кои.

- [ ] **Step 1: Failing tests** (с фалшиви `dial`/`makeLoop`, без мрежа):
  - `open("A")` → `dial("A")`, `makeLoop` получава `room.opts.watch === true` и `layout` от `layoutOf`; `code()==="A"`.
  - `open("B")` след A → A е затворена (фалшивият net има `leave` викан), `code()==="B"`.
  - Отказ на `start()` → `code()===""`, `onGone("A")` е викан.
  - Hooks `onDead()` → `onGone`, нищо друго. Във фалшивите deps няма `play`: тестът гарантира, че не се търси.
  - `close()` два пъти → без грешка.
  - `layoutOf` не сменя `shell.mapOpts()`: тест в същия файл с истинския `createShell` и фалшив fetch.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `command: SideCommand watches a chosen maze as commander beside my game`

---

### Task 5: Кой захранва панела — CommandTarget и връзката в main.js

**Files:**
- Create: `src/app/command/command-target.js`
- Create: `src/app/command/wiring.js`. Сглобява `AttackBook`, `SideCommand`, `CommandTarget` и подава `marks`/`onPick` на световната карта. Така main.js расте минимално.
- Modify: `src/adapters/hud-dom/command-panel.js`:
  - опции `o.anyMine()` и `o.onWant()`;
  - методи `openWhenOwned()` и `reset()`.
  - `reset()` е съществуващото `forget()` плюс затваряне.
  - Бутонът се вижда при `own || mine || o.anyMine()`.
  - Клик, когато не е `canOwn` и не е `owns` → `o.onWant()`.
- Modify: `src/app/main.js`. `huds.update` вика `target.mainUpdate` вместо `panel.update`. В `inputs()` вместо `panel` е `target.mainInput`. WorldMapWiring получава `marks`/`onPick`. Signals получават `book`.
- Test: `test-b0/command-target.test.mjs`, `test-b0/command-panel.test.mjs`

**Interfaces:**
- Consumes: `SideCommand` (Task 4), `AttackBook` (Task 2), `PageState` (`curCode`, `homeCode`, `isMine`, `mine`).
- Produces: `class CommandTarget`.
  - `constructor({ panel, side, state })`.
  - `mainUpdate(v, info)`: към панела само когато `side.code() === ""`. Ако `side.code() === state.curCode` (героят влезе в гледания лабиринт) → `side.close()` и `panel.reset()`.
  - `sideUpdate(v, info)`: подава се като `onFrame` на SideCommand; към панела.
  - `mainInput` / `side.input`. Двете лица на `onIntent`. Панелът има един `onIntent`, който пуска към страничния cb, когато има страничен, иначе към главния.
  - `pick(code)`:
    - код на лабиринта, в който съм → `side.close()`, `panel.reset()`, `panel.openWhenOwned()`;
    - друг мой код → `panel.reset()`, `side.open(code)`, `panel.openWhenOwned()`;
    - не мой → нищо.
    - Пази `lastPicked`.
  - `want()`: `onWant` на панела. Вика `pick(lastPicked || state.homeCode)`, ако е мой; иначе нищо.
  - `jumpAlert(book)`: `pick(book.last())`, ако не е `""`.
  - `viewing(): string`. `side.code()`, ако е отворена; иначе `state.curCode`, когато е мой и панелът е отворен; иначе `""`.
  - `gone(code)`: `onGone` на SideCommand и сигнал `lost` за гледания код. Вика `panel.reset()` и панелът се връща към главния цикъл.

- [ ] **Step 1: Failing tests** (`command-target.test.mjs`, фалшив панел и side):
  - `pick("A")` (мой, не текущ) → `side.open("A")`, `panel.reset` и `openWhenOwned` са викани.
  - После `mainUpdate` не стига до панела; `sideUpdate` стига.
  - `pick(curCode)` → `side.close`, `mainUpdate` отново стига до панела.
  - **Review Focus 2:** `side.code()==="A"`, `state.curCode="A"`, `mainUpdate` → `side.close` е викан.
  - **Review Focus 1:** `gone("A")` → `panel.reset`; следващият `mainUpdate` стига до панела.
  - Заповед от панела, докато има страничен → стига само до cb на `side.input`; без страничен → само до `mainInput`.
  - `want()` без `lastPicked` → `pick(homeCode)`. `jumpAlert` с празна книга → нищо.
  
  В `command-panel.test.mjs`:
  - `anyMine()` true и изглед, който не е мой → бутонът не е `hidden`; клик → `onWant` е викан.
  - `reset()` чисти избрания дух.
- [ ] **Step 2: Run each file, expect FAIL.**
- [ ] **Step 3: Implement** `CommandTarget`, промените в панела, `src/app/command/wiring.js` и връзката в main.js (main.js остава под 300 реда).
- [ ] **Step 4: Run each file, expect PASS.** Run also `test-b0/signals.test.mjs`, `test-b0/worldmap.test.mjs`.
- [ ] **Step 5: Commit** `command: CommandTarget routes the panel between my game and the side maze`

---

### Task 6: Лентата за тревога — КАРТА и ТРЕВОГА, клавиш F

**Files:**
- Modify: `index.html`. Нов `<template id="alertBarTpl">` с текст и три бутона `data-x="map"`, `data-x="jump"`, `data-x="watch"`. Нов бутон `data-x="jump"` горе в `cmdPanelTpl`.
- Modify: `src/adapters/hud-dom/hud.js`. `createAlertBar` клонира шаблона. Махат се ЗАЩИТИ и `onDefend`; идват `o.onMap(code)` и `o.onJump()`. Бутонът `jump` има `data-off`, когато `o.hasAlert()` е false.
- Modify: `src/adapters/hud-dom/command-panel.js`. Бутонът `jump` вика `o.onJump()`; `data-off` по `o.hasAlert()`.
- Modify: `src/adapters/input-keys/keys.js`. Ред за клавиша от `src/config/keys.js` (нов, чете `config.json` `"keys": {"alertJump": "f"}`) с intent `{k:"alertJump"}`, `repeat: false`.
- Modify: на мястото, където loop-ът получава intents, `{k:"alertJump"}` отива към `target.jumpAlert(book)`, а не в ядрото. Изпълнителят намира точката (`src/app/loop.js` / входовете) и избира най-малката промяна. Алтернатива: `createKeys` получава `opts.onAlertJump` и го вика директно.
- Modify: `src/app/main.js`. `onDefend` се маха. `onMap` → `worldMap.controller.toggle()` (отваря), `onJump` → `target.jumpAlert(book)`. `defendPick` остава в `loop-rules.js` само ако друг го ползва; иначе се маха заедно с теста му.
- Modify: `src/lang/en.js`, `src/lang/bg.js`. Махни `siege.defend`. Добави:
  - `siege.map` (en `MAP`, bg `КАРТА`);
  - `siege.jump` (en `ALERT (F)`, bg `ТРЕВОГА (F)`);
  - `cmd.jump` (същото).
- Test: `test-b0/keys.test.mjs` (или съществуващия тест на клавишите), `test-b0/alert-bar.test.mjs` (нов, с фалшив document; ако hud тестовете ползват jsdom-подобен фикстур, ползвай него).

**Interfaces:**
- Consumes: `CommandTarget.jumpAlert(book)`, `AttackBook.last()`.
- Produces: лента без ЗАЩИТИ. `createAlertBar(doc, {onMap, onWatch, onJump, hasAlert})`.

- [ ] **Step 1: Failing tests:**
  - Лентата няма бутон `data-x="defend"` и има `map`, `jump`, `watch`.
  - Клик `map` → `onMap(code)`.
  - `jump` с `hasAlert()` false има `data-off`.
  - **Review Focus 4:**
    - натиснат `f` → `{k:"alertJump"}` (или `onAlertJump` е викан);
    - `f` с `target.tagName==="INPUT"` → нищо;
    - `jumpAlert` с празна книга не хвърля.
- [ ] **Step 2: Run each file, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run each file, expect PASS.**
- [ ] **Step 5: Commit** `alert bar: MAP and ALERT (F) replace DEFEND`

---

### Task 7: Кулите със знамената на малката карта и в панела

**Files:**
- Modify: `src/adapters/render-canvas2d/overlays.js` (`drawMinimap` добавя кулите след духовете)
- Modify: `src/adapters/render-canvas2d/render.js:88` (подава `tintAt` на минимапа)
- Modify: `src/adapters/hud-dom/command-plan.js` (`drawPlan` рисува кулите след стените)
- Modify: `src/config/numbers-table.js` + `config.json`: `PLAN_TOWER` (`"commands.plan.tower"`, %, по подразбиране по избор на изпълнителя, така че знамето се различава)
- Test: `test-b0/command-plan.test.mjs`, `test-b0/minimap-towers.test.mjs` (нов)

**Interfaces:**
- Consumes:
  - `v.siege.towers = [{x, y, holder, ready}]` (holder −1 = неутрална);
  - цвета на държащия, както го смята `drawTowers` (`draw.js:212`, `heroCol(T, v, holder, tint)`; неутрална `T.tower.neutral`).
- Produces: малка кула (кръг в цвета на държащия + знаменце) в мащаба на всяка карта. На минимапа е само в показаните редове (`ROFF`..`ROFF+MH`). В плана: `col.hero(holder, v)` за цвета, `col.neutral` (нов цвят в `col`, подаден от main.js: `T.tower.neutral` от темата) за неутралната.
  - Ако изпълнителят може да извади общото „кръг + знаменце в мащаб s“ от `drawTowers` в една функция за трите места, без да мени големия екран, по-добре.

- [ ] **Step 1: Failing tests** (фалшив ctx, който записва `fillStyle` при `fill`/`fillRect`):
  - Изглед с кула `{x:3, y:4, holder:1}` → в плана има запълване с `col.hero(1, v)`.
  - Неутрална → `col.neutral`.
  - Минимапът при кула в показаните редове рисува с цвета на държащия. Кула извън тях не се рисува.
  - Изглед без `siege` → нищо и без грешка.
- [ ] **Step 2: Run each file, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run each file, expect PASS.**
- [ ] **Step 5: Commit** `towers: the holder's flag on the minimap and the command plan`

---

## Ред и зависимости

1 → 2 → 3 → 4 → 5 → 6. Задача 7 е независима и може по всяко време.

Накрая собственикът проверява на живо, на `http://192.168.100.53:8787`, с два таба:
- атака на втори лабиринт → червена рамка;
- цък → панелът го показва, героят стои;
- F → скок;
- взето знаме → вижда се на малката карта и в панела.
