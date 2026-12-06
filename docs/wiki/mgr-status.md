# Състояние: готово, в работа, планирано

← [Обзор](mgr-overview.md) · Следваща: [Пътна карта →](mgr-roadmap.md)

Сверено с кода към 2026-12-06. Подробно сравнение има в [Дизайн срещу код](design-gdd-vs-code.md).

## Готово (има го в кода и в тестовете)
| Възможност | Доказателство |
|---|---|
| Игра с два бутона, въртящ се лабиринт | `src/app/loop-input.js:17-36`, `src/adapters/render-canvas2d/render.js:1-20` |
| Мрежова игра до 16 места в стая | `net-server.js:99` (PAC_N=16), `src/adapters/net-relay/lockstep.js:4-15` |
| Завладяване на лабиринт чрез знамена (кули) | `src/config/layers/goals.json`, `src/plugins/towers` |
| Обсада на чужд лабиринт, знамена, щит при влизане | `src/plugins/siege/siege-rules.js:100-136` |
| Карта на света с квадрати по спирала, портали N/E/S/W | `relay-world.cjs:41`, `src/config/world.json` |
| Транзит срещу такса | `server/transit/transits.cjs:64`, `server/world/owner-fees.cjs:35-49` |
| Видове духове: пазач, патрул, ловец, засада; модификатори скрит и бърз | `src/plugins/ghost-patrol`, `ghost-route`, `ghost-hunt`, `ghost-ambush`, `ghost-mods` |
| Портфейл с точки, магазин (бомби, спасяване) | `relay-wallet.cjs`, `server/mission/shop.cjs:48-75` |
| Мисии с пратки между квадрати | `src/plugins/mission`, `server/mission/*` |
| Артефакти: бомби, щит, скорост, тласък, скок, живот | `src/plugins/artifacts` |
| Темпо (скорост) на лабиринта от собственика | `src/plugins/tempo`, `server/world/owner-tempo.cjs:70-83` |
| Постоянен цвят на играча | `server/world/hue-book.cjs` |
| Вход с акаунт (Firebase) и гости | `server/identity/*`, `src/adapters/auth-firebase` |
| Запис във файл или Firestore, резервни копия | `relay-store.cjs`, `deploy/backup.sh` |
| Админ страница само за четене | `admin.html`, `src/app/admin/main.js` |
| Сървърна инсталация (Docker, nginx, сертификати) | `deploy/compose.prod.yml` |
| Команди от разстояние: собственикът командва духовете в друг свой лабиринт, без да напуска играта; картата на света е изборът, с червена рамка на нападнатите | `src/app/command/*`, `src/app/worldmap/*`, `server/world/owner-alerts.cjs` |
| Лента за тревога с MAP и ALERT (клавиш F) вместо DEFEND | `src/adapters/hud-dom/hud.js:56-112`, `src/config/keys.js` |
| Кули със знамена върху малките карти и плана на командите | `src/adapters/render-canvas2d/overlays.js:41-42`, `src/adapters/hud-dom/command-plan.js:77-96` |

## В работа (по последните промени)
- Команди от разстояние току-що излязоха (commit-и от `15ee402` до `29ca1b7`). Последните поправки са по удобството: картата и панелът се отварят сами, изборът при портал е кутия върху лабиринта (`f4603d4`), задържана стрелка вече не върти героя (`b3eda05`).
- Обсадата: лабиринтът минава у нападателя само когато той държи **всички** знамена (`8db80c4`, `98f7c93`). Дух, заклещен пред портал, вече не е стена за героя (`e7409b1`).
- Страница с друга карта или други правила връща мястото си на релея (`3e5bdeb`).

## Планирано, но го няма в кода
- Изометричен 3D град (Three.js + модели от Meshy) — само бележка в `src/ports/render.js:1-5` и `src/ports/assets.js:1-5`.
- Пазар като в HoMM3 (сега има само фиксиран магазин).
- Дипломация, войни, кланове, режими CTF и King of the Hill (GDD, `game_design_document.md:200-282`).
- Динамични стилове на лабиринта (GDD `:97-114`).
- Модификатори BAIT, ALERT, LINK и условна логика за духове (GDD `:68-93`).
- Админ страница, която **променя** числата (сега само ги показва).
- Отделна база с регистрация на сървъра е готова; пазарът и 3D са следващите големи стъпки (виж [Пътна карта](mgr-roadmap.md)).

---
← [Обзор](mgr-overview.md) · Следваща: [Пътна карта →](mgr-roadmap.md)
