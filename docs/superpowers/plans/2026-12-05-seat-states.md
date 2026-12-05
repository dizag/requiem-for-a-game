# Едно състояние на място — план

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Телефонът никога не умира сам заради заключен екран, лоша мрежа или заспала стая. Връща се по един път, а сървърът казва в какво състояние е мястото.

**Architecture:** На сървъра едно четене `seatState(r, seat)` и таблица в `onResume`. В клиента една функция `R.comeBack()` заменя всички пътища обратно. Опитите са без лимит, с нарастващо изчакване. Чакането на друг играч вече не убива. Приложението при отказ влиза наново или се прибира у дома, вместо да показва списъка.

**Tech Stack:** Node (`.cjs` сървър), ES модули в браузъра, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-05-seat-states-design.md`

## Global Constraints

- Не пипай `pacman-core.js`.
- Не рестартирай релетата :8766/:8776. Dev се рестартира само със `sh deploy/dev-up.sh`.
- Не пипай Cloudflare auth-proxy на 127.0.0.1:8080. `curl` към `/debug` е забранен.
- Файл под 300 реда. Таблици с функции вместо вложени `if`. Без HTML в JS.
- Числа: `src/config/numbers-table.js` + `config.json`, раздел `relay`:
  - `relay.backFirst` = 0.6 s;
  - `relay.backMax` = 5 s.
- Текстове за играча: само в `src/lang` (en). Ядрото дава ключове.
- Тестове по един файл:
  ```
  o=$(node --test --test-reporter=tap test-b0/<f>.test.mjs 2>&1); echo "$o" | grep -E '^# (pass|fail)'
  ```
- Commit на всяка задача на `conquest-a`, с ред `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Никога push.
- Наблюдателите (`S.watch`) не се променят.

## Review Focus

1. **Телефон, заключен 20–60 s и после отключен.** Връща се в своето място без бутон. Другите са спрели най-много `relay.pauseHold`. (Задача 2: тест „hidden seat sent out…“ остава зелен. Задача 3: нов тест за показване след >`deadMs`.)
2. **Сървърът не отговаря (рестарт или без мрежа).** Опитите вървят без лимит, но никога по-често от 5 s. Не се трупат таймери. (Задача 2: тест с фалшив сокет, който винаги се затваря.)
3. **Стаята заспала, докато ме няма** (`noRound`). В моя лабиринт той се отваря пак. В чужд се прибирам у дома без такса за портал. (Задача 4.)
4. **Втори таб със същия играч** (`net.elsewhere`). Старият спира и не се връща в цикъл. (Задача 2: тест.)
5. **Истински desync.** Продължава да спира играта и не тръгва по пътя обратно. (Задача 3: тест.)

---

### Задача 1: Сървърът — едно състояние на място

**Files:**
- Modify: `server/rooms/seat-queries.cjs` (добави `seatState`)
- Modify: `server/rooms/lockstep.cjs:175-230` (`onResume` по таблица; отказите носят `state`)
- Test: `test-b0/seats.test.mjs`

**Interfaces:**
- Produces:
  - `SeatQueries#seatState(r, seat, ws) -> "play"|"paused"|"away"|"free"|"taken"|"none"`;
  - отказът на `resume` има поле `state` със същата стойност: `{t:"C", refused:true, key, state, ...}`.

Правила, по ред:
1. `none`: няма стая, тя спи (`r.sleeping`) или не е тръгнала.
2. `away`: `r.pending.get(seat)?.cut`.
3. `taken`: друг жив сокет (`readyState===1`, не `ws`) на мястото, без да е cut; или `reserved(r, seat, ws)`.
4. `paused`: има `pending` без cut (прозорец за връщане) или `pausedUntil > now`.
5. `free`: `r.free.has(seat)`.
6. Иначе: `play`.

`onResume` се решава с таблица `{none, away, taken, paused, free, play}` → функция. Отказите `noRound`, `seatTaken` и `seatGone` остават същите ключове. Проверките `private`, `rules`, `badSeat` и `cool` остават преди и след таблицата, както сега.

- [ ] **Step 1:** Тестове `seatState: none/away/taken/paused/free/play`. Изгради стая като в съществуващите тестове в `seats.test.mjs`. За всяко правило има по едно `assert.equal`.
- [ ] **Step 2:** Тест `resume refusal carries state`. Resume към спяща стая връща `refused` с `key:"refused.noRound"` и `state:"none"`.
- [ ] **Step 3:** Пусни `seats.test.mjs`. Очаквано: новите тестове падат.
- [ ] **Step 4:** Направи `seatState` и таблицата в `onResume`. `lockstep.cjs` трябва да остане под 300 реда.
- [ ] **Step 5:** Пусни поотделно `seats`, `lag-cut`, `world-open`, `relay-siege`, `outcome`. Очаквано: всички зелени.
- [ ] **Step 6:** Commit: `Сървър: seatState — едно състояние на място; resume по таблица, отказът носи state`.

### Задача 2: Клиентът — един път обратно `R.comeBack()`

**Files:**
- Modify: `src/config/numbers-table.js` (BACK_FIRST, BACK_MAX), `src/config/config.json` (`relay.backFirst: 0.6, relay.backMax: 5`)
- Modify: `src/adapters/net-relay/relay-socket.js` (`onClose`, махни `redial`/`R.redial`/`S.rc`)
- Modify: `src/adapters/net-relay/relay-inbox.js` (`cut` и `BACK` минават през `comeBack`; махни `R.sendResume`)
- Modify: `src/adapters/net-relay/relay-pump.js` (`setHidden(false)`: един флаг)
- Modify: `src/adapters/net-relay/relay-state.js` (опции `backFirst`/`backMax`, подадени по пътя на `keepMs`)
- Create (ако `relay-socket.js` мине 300 реда): `src/adapters/net-relay/relay-back.js`
- Test: `test-b0/lag-cut.test.mjs`, `test-b0/net-adapter.test.mjs`, `test-b0/numbers-relay.test.mjs`

**Interfaces:**
- Consumes: отказът със `state` (Задача 1).
- Produces:
  - `R.comeBack()` е единственият вход за връщане;
  - `S.backWhenShown` (bool) замества `redialLater` и `resumeLater`;
  - `S.backTry` е броят опити от последния успех, а `S.backTimer` е единственият таймер.

Поведение на `comeBack()`:
1. Ако `S.dead`, `S.watch` или `S.seat<0`, не прави нищо.
2. Ако `S.hidden`, слага `S.backWhenShown=true` и спира keepalive.
3. Ако сокетът е отворен, праща `resume`.
4. Иначе набира нов сокет, след `idh.open` праща `resume`.
5. Ако следващото изчакване изтече без BACK или пакет, опитва пак.
   - Изчакването е `min(backFirst·2^backTry, backMax)`.
   - Винаги има най-много един таймер.

`BACK` или пакетът за моето място нулират `S.backTry` и спират таймера.

Затворен сокет, `cut` и показване след скриване викат само `comeBack()`.

- [ ] **Step 1:** Тест в `numbers-relay.test.mjs`: `relay.backFirst` и `relay.backMax` по подразбиране дават 600 и 5000 ms.
- [ ] **Step 2:** Тест в `net-adapter.test.mjs`: `retries forever with growing wait`.
  - Фалшивият WS винаги се затваря.
  - След 6 затваряния `net.status().dead === false`.
  - Изчакванията (`setTimeout` през подменен часовник) са `600, 1200, 2400, 4800, 5000, 5000`.
- [ ] **Step 3:** Тест `elsewhere stops the return`. След `{t:"ident",k:"elsewhere"}` има `dead === true` и не се отваря нов сокет.
- [ ] **Step 4:** Тест `back resets the wait`. След BACK следващото падане чака отново 600.
- [ ] **Step 5:** Пусни трите файла. Очаквано: новите тестове падат.
- [ ] **Step 6:** Направи `comeBack()` и махни старите пътища (`redial`, `R.redial`, `R.sendResume`, `redialLater`, `resumeLater`, `S.rc`).
- [ ] **Step 7:** Пусни поотделно `net-adapter`, `lag-cut`, `numbers-relay`, `world-open`, `owned-app`. Очаквано: всички зелени, включително „hidden seat sent out waits to be shown before it redials“.
- [ ] **Step 8:** Commit: `Клиент: един път обратно comeBack() — без лимит от 2 опита, изчакване 0.6→5 s`.

### Задача 3: Клиентът не умира сам от чакане

**Files:**
- Modify: `src/adapters/net-relay/lockstep-step.js:28-40`
  - Вместо лепкаво `dead` при `deadMs`/`HOLD_MS`, `status` връща `"lost:p"`.
  - Не слага `ls.dead`.
- Modify: `src/adapters/net-relay/relay-pump.js`
  - `"lost"` вика `R.comeBack()` веднъж на падане (пази с `S.backing`) и спира помпата.
  - `setHidden(false)` при `gap > deadMs` вика `comeBack()` вместо `die("net.otherStopped")`.
- Test: `test-b0/lockstep.test.mjs`, `test-b0/net-adapter.test.mjs`

**Interfaces:**
- Consumes: `R.comeBack()` (Задача 2).
- Produces: статус `"lost:p"` от `ls.status(T)`. Вече няма `"dead:p"` от чакане. `ls.desync` си остава смърт.

- [ ] **Step 1:** Тест в `lockstep.test.mjs`: `long wait is lost, not dead`. Без вход над `deadMs` статусът започва с `"lost"` и `ls.dead === false`.
- [ ] **Step 2:** Тест в `net-adapter.test.mjs`: `shown after long hide asks the relay`. При скрит → показан след 11 s се праща `resume`, а `dead === false`.
- [ ] **Step 3:** Тест `desync still dies`. При различен H остава `dead === true` и не се праща `resume`.
- [ ] **Step 4:** Пусни двата файла. Очаквано: новите тестове падат.
- [ ] **Step 5:** Направи промяната. `net.otherStopped` и `net.connLost` могат да останат в lang, ако се ползват другаде; ако не, махни ги.
- [ ] **Step 6:** Пусни поотделно `lockstep`, `net-adapter`, `lag-cut`, `lockstep-dispatch`, `relay-siege`. Очаквано: зелени.
- [ ] **Step 7:** Commit: `Клиент: дълго чакане не убива — пита сървъра (comeBack)`.

### Задача 4: Приложението — влез наново или се прибери у дома

**Files:**
- Modify: `src/app/session/lost-room.js`
  - `lostLive`/`lostOnReturn` се заменят с `afterRefusal(state, key, ...)`.
  - Тя връща `"reopen"` (моят лабиринт), `"home"` (чужд лабиринт) или `"list"` (окончателен отказ).
- Modify: `src/app/session/session-hooks.js` (`onDead`), `src/app/session/session-opener.js:136-145` (catch на `loop.start`)
- Modify: `src/adapters/net-relay/relay-bundles.js` (`refusedBy` пази и `m.state` в `S.refusedState`), `relay-pump.js` (`net.status()` дава `refusedState`)
- Test: `test-b0/session-hooks.test.mjs`, `test-b0/session-opener.test.mjs`

**Interfaces:**
- Consumes: `net.status().refused` (ключ) и `net.status().refusedState` (Задача 1).
- Produces: `afterRefusal({key, state}, {mine:boolean}) -> "reopen"|"home"|"list"`. Таблица:

| Отказ | Резултат |
|---|---|
| `state:"none"` или ключ `refused.noRound` / `refused.seatGone` | `mine ? "reopen" : "home"` |
| `seatTaken`, `cool`, `private`, `rules`, `noMap`, `net.elsewhere`, desync | `"list"` |

И `"reopen"`, и `"home"` водят до `play({kind:"maze"})`. Разликата е само в надписа: при `"home"` той казва, че стаята я няма.

Пази `reopened` срещу цикъл: най-много веднъж на всеки 10 s.

- [ ] **Step 1:** Тестове `afterRefusal` за всеки ред от таблицата.
- [ ] **Step 2:** Тест в `session-hooks.test.mjs`: `onDead in a foreign room that is gone goes home`.
- [ ] **Step 3:** Пусни двата файла. Очаквано: новите тестове падат.
- [ ] **Step 4:** Направи промяната. Обнови заглавния коментар на `lost-room.js`.
- [ ] **Step 5:** Пусни поотделно `session-hooks`, `session-opener`, `session-parts`, `owned-app`, `reports-path`. Очаквано: зелени, като се помнят старите падания (виж по-долу).
- [ ] **Step 6:** Commit: `Приложение: отказ при връщане — моят лабиринт наново, от чужд у дома, списък само при окончателен отказ`.

### Задача 5: Надписите

**Files:**
- Modify: `src/lang/en/*.js`, където е `net.resuming`. Добави `net.comingBack`: „Coming back…“.
- Modify: `src/adapters/net-relay/relay-pump.js`
  - `comeBack` показва `net.comingBack`.
  - След 2 s нормална игра от `net.resuming` надписът се чисти (`S.msg=""`, `onStatus("")`).
- Test: `test-b0/net-adapter.test.mjs`

- [ ] **Step 1:** Тест `resuming line clears once play flows`. След `stalled → ok` и още 2 s тикове `net.status().msg === ""`.
- [ ] **Step 2:** Пусни файла. Очаквано: тестът пада.
- [ ] **Step 3:** Направи промяната. Срокът от 2 s е число в `numbers-table.js` (`relay.lineKeep`).
- [ ] **Step 4:** Пусни `net-adapter`, `numbers-relay`. Очаквано: зелени.
- [ ] **Step 5:** Commit: `Надпис: „Coming back…“ по време на връщане; RESUMING изчезва, щом играта тръгне`.

### Задача 6: Проверка на живо

- [ ] **Step 1:** Рестартирай dev с `sh deploy/dev-up.sh`. Не пипай :8766/:8776.
- [ ] **Step 2:** Отвори два таба: дете на `localhost:8787` и посетител на `127.0.0.1:8787` в лабиринта на детето.
- [ ] **Step 3:** Скрий детския таб за 40 s и го покажи.
  - Посетителят е спрял най-много около 10 s.
  - Детето се връща без бутон.
  - Няма „RESUMING“, когато играта върви.
- [ ] **Step 4:** Затвори сокета на посетителя (`net.dropSocket()` в конзолата) 6 пъти подред. Посетителят се връща всеки път.
- [ ] **Step 5:** Остави и двата таба скрити, докато стаята заспи (празна → спи). Покажи посетителя: той се прибира в своя лабиринт.
- [ ] **Step 6:** Запиши резултата в ledger-а. Пусни още веднъж всички файлове от задачи 1–5.

**Стари падания, не са от тази работа:** `app-smoke` (golden hash), `session-hash` („sessionHash uint32“) и `session-hooks` („frame hands the portal the session's readout“, поле `owned`). Задача 4 пипа `session-hooks`. Ако последният тест още пада по същата причина, остави го и го отбележи.
