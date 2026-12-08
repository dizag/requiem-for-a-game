# Нов контрол на духовете — план за изпълнение

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Панелът COMMAND праща група духове с едно цъкане в ПАТРУЛ или ЗАСАДА. Засадата е истинска примамка от раницата на собственика с радар около нея. Платилият минувач не се гони.

**Architecture:**
- ПАТРУЛ е сегашният шаблон `ghost.patrol` с област около точката и `onDetect:"aggressive"`.
- ЗАСАДА е `ghost.ambush` с ново поле `bait:true`: духът стои у дома, а собственият му спусък мълчи. Спусъкът е радарът на примамката. Той е общ за лабиринта и живее в слоя на `ghost-ambush`.
- Примамката е купчинка в слоя `artifacts` със знак `bait:1`. Поставя я relay-only команда `baitSet`.
- Предметът се взима там, където живее раницата:
  - собственикът седи в стая: `packTake` там, отговор с доклад `baitTook`;
  - не седи никъде: `KitBook.takeOne`.
- Нова сървърна част `OwnerBait` движи двете стъпки и връща предмета при всеки провал.

**Tech Stack:** ES модули в браузъра, Canvas 2D, Node `node:test`, сървър CommonJS (`server/**/*.cjs`).

**Spec:** `docs/superpowers/specs/2026-12-08-ghost-command-design.md`

## Global Constraints

- `pacman-core.js` не се пипа. `src/core/machine/util.js` и `ghost-aim.js` може (спецификацията забранява само pacman-core.js).
- Файлове под 300 реда. `command-panel.js` е 292 реда: новото отива в нови файлове, а панелът губи старите бутони.
- Таблици с функции вместо вложени if. Без HTML в JS: новите бутони и редът с раницата идват от `<template>` в `index.html`.
- Надписите са в `src/lang/en/command.js` и `src/lang/bg.js` (и двата). Числата са в `src/config/config.json` + `src/config/numbers-table.js`. Цветовете са в темата (`src/adapters/assets-pixelnight/theme.js`).
- Числа: `PATROL_AREA` = 3 (клетки радиус, път `commands.patrol.area`, граници 1–10). `BAIT_RADAR` = 10 (клетки по пътя, път `ghosts.ambush.baitRadar`, граници 1–30). `AMBUSH_ESCAPE` и `AMBUSH_REST` остават.
- Нови relay-only имена: `baitSet`, `baitClear`, `packTake`. Добавят се и в двата списъка: `src/adapters/net-relay/relay-protocol.js` `RELAY_ONLY` и `server/config/relay-limits.cjs`.
- Старите видове (`ghost.route`, `ghost.hunt`, пасивният режим, добавките) остават в правилата. Изчезват само от панела.
- Никога CID към страницата или в лога.
- Тестове само на единиците, един файл наведнъж: `node --test --test-timeout=20000 test-b0/<file>`. Вече падат отпреди: ghost-hooks, siege-ghosts, view („siege towers“), два в worldmap.test.mjs. Те не се поправят тук.
- Комит само с `git add <файловете>`. Съобщението завършва с `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Без push. Без рестарт на релетата.

## Review Focus

1. **Две бързи цъкания в ЗАСАДА**, докато първото още чака `baitTook`. Двете взимания стигат до примамка по ред; вторият `baitSet` връща първия предмет. Нищо не се губи. Тест: Task 4 (опашка по cid, FIFO).
2. **Лабиринтът заспива между `baitTook` и `baitSet`.** Печатът се проваля и предметът се връща в раницата на собственика (KitBook + `give`, ако седи). Тест: Task 4.
3. **Платилият изяжда дух:** примирието му свършва и радарът вече го засича. Тест: Task 1.
4. **Радарът се задейства, а в лабиринта няма жив дух:** няма събитие, няма грешка, почивката не се пуска. Тест: Task 3.
5. **Избран дух умира**, докато е в групата: цъкането праща само на живите; ВСИЧКИ избира само живите. Тест: Task 5.

---

### Task 1: Платилият минувач не се засича

**Files:**
- Modify: `src/core/machine/util.js` (до `ghostFriend`, ~ред 55)
- Modify: `src/plugins/ghost-patrol/index.js` (`nearestIntruder`, ~ред 119)
- Modify: `src/core/machine/ghost-aim.js` (`nearestIntruder`, ~ред 116)
- Test: `test-b0/ghost-transit.test.mjs` (нов)

**Interfaces:**
- Produces: `paidPasser(w, h) -> boolean` и `ghostIgnores(w, h) -> boolean` (= `ghostFriend || paidPasser`), изнесени от util.js. Task 3 ги ползва за радара (чрез `nearestIntruder`).

- [ ] **Step 1: Тестове** в `ghost-transit.test.mjs` върху собствен лабиринт с portals и siege, с два героя: собственик и чужд.
  - `paidPasser` е true, когато `w.transit(id)===true` и `shield[id] > w.tick`; false без transit, false след `truceOff` (`shield = w.tick`).
  - `nearestIntruder(w, x, y, 30)` от ghost-patrol връща null за платилия на 1 клетка и героя за неплатилия.
  - Пазач `ghost.patrol` (aggressive) не гони платилия 50 тика (нито една заповед chase с неговото id).
  - Платилият изяжда дух (при `truceGhost`): после `paidPasser` е false и `nearestIntruder` го връща.
- [ ] **Step 2:** Пусни, очаквай FAIL (`paidPasser` не е изнесен).
- [ ] **Step 3: Код.** `paidPasser(w,h)` = `typeof w.transit === "function" && w.transit(h.id) === true && (w.layerState.siege?.shield?.[h.id] ?? -1) > w.tick`. Двата `nearestIntruder` прескачат `ghostIgnores`, не само `ghostFriend`. Ако правилото на siege не сваля примирието при изяден дух, последният тест показва това. Тогава спри и докладвай: спецификацията казва „както днес“, не го добавяй сам.
- [ ] **Step 4:** Пусни ghost-transit, ghost-patrol, ghost-ambush, ghost-hunt, siege-answers: PASS (освен известните стари падания).
- [ ] **Step 5:** Комит „ghosts: a paid passer is not detected“.

---

### Task 2: Примамката в света

**Files:**
- Create: `src/plugins/artifacts/bait.js` (команди и помощници; relay-cmds.js е 151 реда и не расте)
- Modify: `src/plugins/artifacts/layer.js` (`copyPile`, `VALID`, `copy`: незадължително поле `bait`)
- Modify: `src/plugins/artifacts/floor.js` (изнеси `isFree`)
- Modify: `src/plugins/artifacts/index.js` (слей `baitCmds` с `relayCmds`)
- Modify: `src/plugins/artifacts/view.js` (`floor` записът носи `bait:true` само за `seat === w.ownerSeat`)
- Modify: `src/adapters/net-relay/relay-protocol.js:19`, `server/config/relay-limits.cjs:130`
- Test: `test-b0/artifacts-bait.test.mjs` (нов, с local `world()` като artifacts-floor.test.mjs)

**Interfaces:**
- Produces (от `bait.js`):
  - `baitOf(w) -> {key, x, y} | null`: купчинката с `bait:1`, най-много една.
  - Команди, всички relay-only, `{check, apply}`:
    - `baitSet{type, count:1, left, hp, x, y}`;
    - `baitClear{}`;
    - `packTake{seat, type}`.
  - Доклади:
    - `{k:"baitTook", seat, type, left, hp}`: един брой е взет от раницата на seat;
    - `{k:"baitBack", type, count, left, hp}`: предметът се връща на собственика.
- Купчинката е `{key, type, count, left, hp, bait:1}`. Без `bait` е обикновена купчинка; старите записи се четат, хешът им е същият.

- [ ] **Step 1: Тестове.**
  - `baitSet` на свободна клетка оставя една купчинка с `bait:1` и `baitOf` дава нейната клетка.
  - Втори `baitSet` маха първата примамка, слага новата и докладва `baitBack` с типа на първата.
  - `baitSet` на заета клетка (купчинка, портал, стена) не слага нищо и докладва `baitBack` със **същия** предмет. Предметът не се губи.
  - `baitClear` маха примамката и докладва `baitBack`. Без примамка не прави нищо и не докладва.
  - Чужд герой стъпва на клетката: предметът е в неговата раница и `baitOf` е null. Същото за героя на собственика.
  - `packTake{seat,type}`:
    - при count 2 оставя 1 и докладва `baitTook`;
    - при count 1 маха слота;
    - без такъв тип, или ако слотът е `on`, не прави нищо и не докладва;
    - после идва обикновеният `{k:"pack"}`.
  - `serialize` → `restore` пазят `bait:1`; `checksum` се мени с него.
  - Изгледът: собственикът вижда `bait:true`, чуждият герой не.
  - Страницата не може да прати `baitSet` (`RELAY_ONLY` го съдържа и в двата списъка).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Код.** `check` на `baitSet`:
  - типът е в CATALOG;
  - `count === 1`;
  - `x, y` са цели в дъската.

  Свободата на клетката **не** е в `check`: зает `baitSet` се прилага като връщане, иначе предметът изчезва. Взетият брой от `packTake` носи `left/hp` на слота, ако е последният; иначе `fresh(CATALOG, type)`. Докладите тръгват по същия път като `tellPack`.
- [ ] **Step 4:** artifacts-bait, artifacts-floor, artifacts-relay: PASS.
- [ ] **Step 5:** Комит „artifacts: a bait pile and its relay commands“.

---

### Task 3: Радарът на примамката задейства засадата

**Files:**
- Modify: `src/plugins/ghost-ambush/pincer.js` (`pointSpots`, `assignPincer`)
- Modify: `src/plugins/ghost-ambush/index.js` (`check`/`valid`/`make` приемат `bait`; нов слой `radar`; тикът)
- Modify: `src/plugins/ghost-ambush/rules.js` (спусъкът на духа мълчи при `tpl.bait`; краят на събитие `"bait"`)
- Modify: `src/config/config.json`, `src/config/numbers-table.js` (`BAIT_RADAR`)
- Test: `test-b0/ghost-bait.test.mjs` (нов, с `ownedWorld` като ghost-ambush.test.mjs)

**Interfaces:**
- Consumes: `baitOf(w)` (Task 2), `nearestIntruder` от ghost-patrol (вече с `ghostIgnores`, Task 1).
- Produces:
  - `pointSpots(w, x, y) -> {front:{cell:null, exits}, back:{cell:null, exits:[]}}`. `exits` са най-близките разклонения по всяка отворена посока от (x,y), подредени по разстояние.
  - `assignPincer` приема `commander < 0` (никой не гони пръв) и прескача слотове с `cell === null`.
  - Шаблонът `{kind:"ghost.ambush", home:[x,y], restUntil:-1, bait:true}`.
  - Слоят `radar: {restUntil}`, начално -1, сериализиран и в checksum.

- [ ] **Step 1: Тестове.**
  - Чужд герой на 9 клетки по пътя от примамката пуска едно събитие `kind:"bait"`. Всички живи духове (и тези на ПАТРУЛ) получават hold на изход или chase. Ако духовете са по-малко от изходите, holds са на най-близките изходи.
  - На 11 клетки: нищо.
  - Собственикът и платилият на 1 клетка: нищо.
  - Нова примамка по време на събитието: то продължава.
  - Краят:
    - героят умира: събитието свършва и `radar.restUntil = tick + AMBUSH_REST`;
    - бяга по-далеч от `AMBUSH_ESCAPE` от всички духове: същото;
    - засилва се: духовете бягат, както днес.
  - Преди `restUntil` радарът мълчи.
  - Дух с `bait:true` не се задейства сам, когато герой мине на `AMBUSH_RANGE` от него. Стар `ghost.ambush` без `bait` още се задейства (старите записи).
  - Взета примамка: радарът мълчи.
  - Без жив дух: няма събитие и `restUntil` не се мени.
  - `BAIT_RADAR` е 10 в `DEFAULTS`, а `checkConfig` минава.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Код.** Тикът (`ambushTick` или нов ред в таблиците):
  - условието е: `baitOf(w)`, `w.tick >= radar.restUntil`, никакво живо събитие `"bait"`, `nearestIntruder(w, bx, by, BAIT_RADAR)`;
  - после `newEvent(w, {kind:"bait", by:-1, hero})`, `assignPincer(w, pointSpots(w,bx,by), всички неизядени духове, -1)` и `give` за всеки.

  Ако `newEvent` не приема `by:-1`, разреши го там (това е ghost-orders). Краят на `"bait"` ползва същите проверки като засадата, но почивката отива в `radar.restUntil`, не на командир.
- [ ] **Step 4:** ghost-bait, ghost-ambush, ghost-orders, numbers: PASS.
- [ ] **Step 5:** Комит „ghost-ambush: the bait radar springs the trap“.

---

### Task 4: Релето взима и връща предмета

**Files:**
- Create: `server/world/owner-bait.cjs` (`class OwnerBait`, по образеца на `owner-tempo.cjs` и `shop.cjs`)
- Modify: `server/mission/kit-book.cjs` (`takeOne`)
- Modify: `server/compose/message-table.cjs` (`bait: (ws, m) => ownerBait.onBait(ws, m)`), и мястото, където се създава `ownerTempo`
- Test: `test-b0/owner-bait.test.mjs` (нов; фалшиви `stamps`, `kits`, `records`, `events` по образеца на economy-side.test.mjs)

**Interfaces:**
- Consumes: командите и докладите от Task 2; `KitBook.seatOf`, `add`, `giveAt`, `cidAt`; `RoomStamps.stamp`, `tickOf`.
- Produces:
  - `KitBook.takeOne(pid, type) -> {type, left, hp} | null`: маха един брой и записва.
  - Страницата праща `{t:"bait", code, type, x, y}` или `{t:"bait", code, clear:true}`.
  - Отговорът е `{t:"bait", code, ok:true}` или `{t:"bait", code, refused:"<lang key>"}`. Ключове: `refused.baitOwner`, `refused.baitNoItem`, `refused.baitAsleep`.

- [ ] **Step 1: Тестове.**
  - Не-собственик: отказ `refused.baitOwner` и нищо не се печата.
  - Заспал лабиринт (`tickOf` е null): отказ `refused.baitAsleep` и нищо не се взима.
  - Собственикът не седи никъде:
    - `takeOne` маха 1;
    - `baitSet` се печата в лабиринта (`stamp(r, null, …)`) с `left/hp` от `takeOne`;
    - без предмет: `refused.baitNoItem`.
  - Собственикът седи в стая S:
    - `packTake{seat,type}` се печата в S, още без `baitSet`;
    - доклад `baitTook` от S за същия seat: `baitSet` в лабиринта;
    - доклад за друг seat или без чакаща заявка: нищо.
  - Две заявки една след друга: два `baitTook` дават два `baitSet` с точките в същия ред (опашка по cid).
  - `baitSet` не се печата (лабиринтът заспа между стъпките): предметът се връща (`kits.add`, после `giveAt`, ако седи).
  - Доклад `baitBack` от лабиринта: `kits.add(owner, {type, count})`, после `giveAt`, ако собственикът седи.
  - `clear:true` от собственика: печата `baitClear`.
  - Никое съобщение към страницата и никой ред в лога не съдържа cid.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Код.**
  - Собственикът се проверява като в `OwnerTempo` (`records.recAt(sq).cid === ws.cid`). Чакащите заявки са `Map<cid, [{code,type,x,y}]>`.
  - Докладите идват по събитието `"report"` `{r, tick, e}`. Само `REPORTS.pack` на KitBook пипа kit; новите два вида се слушат в `OwnerBait`.
  - **Ruling:** върнатият предмет идва като пресен (`give` носи само `{type,count}`). Цена: износен щит се връща цял. Приемливо, защото не е дублиране.
- [ ] **Step 4:** owner-bait, economy-side, mission-rooms: PASS.
- [ ] **Step 5:** Комит „relay: an owner's bait, taken where the pack lives“.

---

### Task 5: Логиката на панела: група, два вида, едно цъкане

**Files:**
- Modify: `src/adapters/hud-dom/command-orders.js` (новото състояние и натисканията)
- Create: `src/adapters/hud-dom/command-bait.js` (избор на предмет: `pickBait`)
- Modify: `src/adapters/hud-dom/command-panel-rules.js` (`KINDS` само `patrol` и `ambush`; `PATROL_AREA`)
- Modify: `src/adapters/hud-dom/command-queue.js` (`flushOrders` праща всички чакащи духове в един кадър)
- Modify: `src/config/config.json`, `src/config/numbers-table.js` (`PATROL_AREA`)
- Test: `test-b0/command-group.test.mjs` (нов). Пренапиши тестовете в `command-panel.test.mjs` и `command-tpl.test.mjs`, които проверяват махнатите видове и превключватели. Изтрий само тях и кажи кои в доклада.

**Interfaces:**
- Produces:
  - `newState(view) -> {sel:Set<int>, type:"patrol"|"ambush", baitType:string|null}`: `sel` са всички живи духове, `type` е `"patrol"`.
  - `pressGhost(S, g)` го маха от групата или го връща. `pressAll(S, view)` избира всички живи. `pressType(S, type)` сменя вида. Нито едно от трите не праща нищо.
  - `tapCell(S, view, cell, pack) -> intent[]`:
    - ПАТРУЛ: по едно `{k:"cmd", c:{k:"tpl", ghost, kind:"ghost.patrol", region, onDetect:"aggressive", range}}` на жив избран дух. `region` е `regionOf(view, c ± PATROL_AREA)`.
    - ЗАСАДА: по едно `{k:"cmd", c:{k:"tpl", ghost, kind:"ghost.ambush", home:[клетката на духа], bait:true}}` и едно `{k:"bait", type, x, y}`.
  - `pressClear(S) -> [{k:"bait", clear:true}]`.
  - `pickBait(pack, last) -> type | null`: `last`, ако го има в раницата с count > 0; иначе първият слот с count > 0; иначе null.
  - `baitBlock(S, view, cell, pack) -> null | "cmd.bait.none" | "cmd.bait.busy"`: няма предмет, или на клетката вече има купчинка (`view.plugins.artifacts.floor`).

- [ ] **Step 1: Тестове.**
  - Отваряне: избрани са всички живи духове.
  - Цъкане на дух го маха; второ го връща; ВСИЧКИ връща всички живи.
  - ПАТРУЛ с 3 избрани: едно цъкане дава 3 `tpl` с `onDetect:"aggressive"` и област с радиус 3.
  - Стена: най-близката отворена клетка, както днес.
  - ЗАСАДА: `tpl` на всеки избран с неговата клетка за `home` и точно едно `{k:"bait"}`.
  - ЗАСАДА без предмет или на заета клетка: `[]` и `baitBlock` дава ключа.
  - Празна група: `[]`.
  - Мъртъв дух в групата: не получава заповед.
  - `pickBait`: последният вид, ако го има; иначе първият; иначе null.
  - `flushOrders` с 4 чакащи духа праща и четирите в един кадър; спира при първия отказ и пази останалите.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Код.** Махни `onDetect`, `mod`, `route`, `DETECT_TYPES`, `SEND_ON_PRESS` и `memo` от панела. `syncFromView` вече не трябва за избора; махни го или го сведи до проверка, че избраните духове още са живи.
- [ ] **Step 4:** command-group, command-panel, command-tpl, command-sync, command-plan: PASS.
- [ ] **Step 5:** Комит „command panel: a group, two kinds, one tap“.

---

### Task 6: Изгледът на панела, раницата и пръстенът на радара

**Files:**
- Modify: `index.html` (шаблонът `cmdPanelTpl`: бутон ВСИЧКИ `data-x="all"`, два бутона за вид, ред `.cmdp-pack` с шаблон за предмет `data-bait="<type>"`, ИЗЧИСТИ, ред за кратък надпис `.cmdp-msg`; махни detect/mod/guard/hunt)
- Modify: `src/adapters/hud-dom/command-panel.js` (таблиците `CLICK` и `LIT` с новите бутони; група с рамка; AMBUSH притъмнен с `cmd.bait.none`)
- Create: `src/adapters/hud-dom/command-pack.js` (рисува реда с раницата от шаблона; избраният предмет е светнат)
- Modify: `src/adapters/hud-dom/command-plan.js` (пръстенът на радара около `floor` с `bait:true`, радиус `BAIT_RADAR`)
- Modify: `src/adapters/assets-pixelnight/theme.js` (цветове `radar`, `bait`)
- Modify: `src/lang/en/command.js`, `src/lang/bg.js`
- Modify: `src/app/main.js` (най-много ~8 реда) и мрежата на страницата, по образеца на `src/app/tempo/wiring.js`:
  - `{k:"bait"}` намерения тръгват като `{t:"bait", code, …}`;
  - отговорът `{t:"bait"}` показва `t(refused)` в `.cmdp-msg`;
  - раницата идва от собствения ми изглед (`view.plugins.artifacts.pack` на главния цикъл), не от страничния.
- Test: `test-b0/command-panel.test.mjs`, `test-b0/command-plan.test.mjs`, `test-b0/command-panel-remote.test.mjs`

**Interfaces:**
- Consumes: всичко от Task 5; `view.plugins.artifacts.floor[i].bait` (Task 2); `BAIT_RADAR` (Task 3).
- Надписи (en / bg):
  - `cmd.all` ALL / ВСИЧКИ;
  - `cmd.type.patrol` PATROL / ПАТРУЛ;
  - `cmd.type.ambush` AMBUSH / ЗАСАДА;
  - `cmd.clear` CLEAR / ИЗЧИСТИ;
  - `cmd.bait.none` "No item for bait" / „Няма предмет за примамка“;
  - `cmd.bait.busy` "Something lies there" / „Там вече има предмет“;
  - `refused.baitOwner` "Not your maze" / „Лабиринтът не е твой“;
  - `refused.baitNoItem` = текста на `cmd.bait.none`;
  - `refused.baitAsleep` "The maze is asleep" / „Лабиринтът спи“.

- [ ] **Step 1: Тестове.**
  - Отворен панел: 4 духа с рамка.
  - Цъкане на точка в плана: в същия кадър излизат 4 команди (фалшив `emit`).
  - Празна раница: ЗАСАДА е притъмнена и `.cmdp-msg` показва `cmd.bait.none`.
  - Цъкане на друг предмет: той е светнат и следващото `{k:"bait"}` носи неговия тип.
  - Отговор с `refused`: показва се неговият превод.
  - Планът рисува пръстена (`arc` с цвета `radar`) само при примамка в изгледа.
  - Махнатите бутони ги няма в шаблона.
  - Целият панел се вижда без превъртане: височината на шаблона не е по-голяма от днешната. Провери в тест с броя редове или кажи как си проверил.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Код.** `command-panel.js` остава под 300 реда.
- [ ] **Step 4:** Трите теста PASS, плюс command-commanding и side-command.
- [ ] **Step 5:** Обнови README: в „Ghosts“ два вида (patrol, ambush с примамка); махни „Modifiers“; отметни „bait“ в „Smarter ghosts“ като частично. Комит „command panel: the pack row, ALL, the radar ring“.
