# Архитектура (за програмисти)

← [Дизайн срещу код](design-gdd-vs-code.md) · Следваща: [Папки →](dev-folders.md)

## Две програми
1. **Страницата** (`index.html` → `src/app/main.js`) — смята играта, рисува, праща натисканията.
2. **Релейът** (`net-server.js`) — препраща ходовете, пази света (квадрати, собственици, портфейли), решава резултатите по съгласие.

Играта е **детерминистична**: всяка страница смята едно и също от едни и същи входове. Релейът не смята ходовете на играта; той само смята пакета за наваксване (`net-catchup.js`) с ядрото.

## Шестоъгълна архитектура (портове и адаптери) в страницата
- **Портове** — договори само с JSDoc, без код (`export {}`): `src/ports/assets.js`, `auth.js`, `hud.js`, `input.js`, `net.js`, `render.js`.
- **Адаптери** — изпълнения: `src/adapters/assets-pixelnight`, `auth-firebase`, `auth-none`, `hud-dom`, `input-bot`, `input-keys`, `input-touch`, `net-relay`, `render-canvas2d`.
- **Ядро** `src/core` — чиста логика. Няма DOM, WebSocket, fetch (проверено с grep). Внася само `src/config/*` и списъка с добавки `src/plugins/index.js` (`src/core/sim/options.js:5`, `src/core/index.js:5`, `src/core/view.js:21`).
- **Приложение** `src/app` — свързва всичко. Единственото място, където се създават адаптерите, е `src/app/main.js` (composition root). Втори такъв е админ страницата `src/app/admin/main.js`.
- Командите от разстояние (`src/app/command/`) са отделна част на приложението: `CommandWiring` (`src/app/command/wiring.js`) сглобява `AttackBook` (кои мои лабиринти са нападнати), `SideCommand` (втора, „странична“ връзка към релея, която гледа избран мой лабиринт като командир и не рисува на големия екран) и `CommandTarget` (кой цикъл захранва панела за команди: моята игра или страничният). В `main.js` се създава само `CommandWiring`.
- Адаптерите не внасят ядрото: рисувачът описва изгледа само с JSDoc (`src/adapters/render-canvas2d/render.js:6-7`); мрежата получава света чрез обратни извиквания (`src/adapters/net-relay/relay-net.js:20`).

```mermaid
flowchart TB
  subgraph Adapters["Адаптери"]
    IK["input-keys"]
    IT["input-touch"]
    IB["input-bot"]
    RC["render-canvas2d"]
    HD["hud-dom"]
    NR["net-relay"]
    AF["auth-firebase / auth-none"]
    AP["assets-pixelnight"]
  end
  subgraph Ports["Портове: src/ports"]
    PI["input"]
    PR["render"]
    PH["hud"]
    PN["net"]
    PA["auth"]
    PS["assets"]
  end
  subgraph App["Приложение: src/app"]
    MAIN["main.js: сглобяване"]
    LOOP["loop.js: цикъл"]
    FEAT["lobby, portal, shop, fee, tempo, mission, worldmap, command, account"]
  end
  subgraph Core["Ядро: src/core"]
    SIM["sim.js: createWorld"]
    MACH["machine: таблици с правила"]
    VIEW["view.js: buildView"]
  end
  PLUG["src/plugins"]
  CONF["src/config: JSON"]
  IK & IT & IB -.-> PI
  RC -.-> PR
  HD -.-> PH
  NR -.-> PN
  AF -.-> PA
  AP -.-> PS
  MAIN --> Adapters
  MAIN --> LOOP
  MAIN --> FEAT
  LOOP --> PI & PR & PH & PN
  LOOP --> SIM
  LOOP --> VIEW
  SIM --> MACH
  SIM --> PLUG
  SIM --> CONF
  PLUG --> CONF
```

## Релеят: SOLID разделяне
- `net-server.js` е само сглобяване (composition root). Частите са в `server/**`; редът на създаване е в `net-server.js:141-287`.
- Долна част не вика горна директно; тя излъчва събитие по общата шина `RelayEvents` (`server/events.cjs:6-20`), а сглобяването абонира горната част. Списък на събитията — в [Поток на данни](dev-data-flow.md#събития-в-релея).
- Съобщенията се разпределят по таблица (`server/compose/message-table.cjs:12-57`) от `MessageRouter` (`server/protocol/message-router.cjs`).
- HTTP адресите също са таблица (`server/http/routes.cjs:39-56`).

```mermaid
flowchart LR
  WS["WebSocket /room"] --> MR["MessageRouter"]
  HTTP["HTTP"] --> HR["HttpRoutes"]
  MR --> ID["identity: IdentityGate, AccountDesk"]
  MR --> JF["join: JoinFlow, 24 стъпки"]
  MR --> RM["rooms: Lockstep, FrameRelay, Seats, Outcomes, SnapJudge"]
  MR --> WD["world: conquest, owner-fees, owner-tempo, world-queries"]
  MR --> EC["mission, shop, transit, portal"]
  RM -- "RelayEvents" --> WD
  RM -- "RelayEvents" --> EC
  WD --> ST["store: файл / Firestore / памет"]
  EC --> ST
```

## Правила като данни
- Правилата на играта са таблици в JSON: `src/config/layers/*.json` и `tables.json` на всяка добавка.
- Състоянието на обект не се пази; изчислява се от проверки (`src/core/machine/states.js:56-70`).
- Ключовете за съвпадение при сблъсък са `mode, rel, shield, aState, bState, tpl` (`src/core/machine/lookup.js:13`).
- Вижте [Машини на състоянията](dev-state-machines.md) и [Добавки](dev-plugins.md).

## Неясно / отклонения
- `src/app/loop-open.js:3` внася `SIEGE_SEATS` направо от добавката `siege` (приложение → добавка). Дали е умишлено — неясно.
- Портът `net` не описва `setDrop`, а адаптерът го има (`src/adapters/net-relay/relay-api.js:81`; ползва го `src/harness/pac.js:97`).

---
← [Дизайн срещу код](design-gdd-vs-code.md) · Следваща: [Папки →](dev-folders.md)
