# Лабиринт-скролер «Пакман с две бутона»

Страницата на играта: `index.html` (JS модули + canvas).
Пуска се през сървъра, не с двоен клик: `sh deploy/dev-up.sh`, после
`http://127.0.0.1:8787` (`/` е `index.html`; виж `docs/server.md`, „Dev“).

## Идеята
Пакман НЕ се движи по екрана — той седи долу в центъра.
Движи се ЛАБИРИНТЪТ:
- напред: лабиринтът плъзга НАДОЛУ непрекъснато (плъзгането е функция
  на времето между tick-овете — без подскачане);
- завой: целият лабиринт се ЗАВЪРТА с 90° около Пакмана (плавно довъртане).

Лабиринтът е бинарна матрица `maze[x + y*COLS]` (1 = стена, 0 = път).
ЦЯЛОТО движение е организирано само в матрицата. Нищо не лети.

## Модел на движението (като в оригинала)
- Движението е на ИНТЕРВАЛИ = една клетка. Посоката на един интервал се
  выбира при tick (границата на клетките) и е ФИКСИРАНА за цялата плъзка.
- Бутоните НЕ мърдат нищо веднага. Те само ЗАПИСВАТ желана посока
  (`player.want`) върху последно записаната. Два последователни натиска =
  180° назад.
- На следващата граница: записаната посока възможна ли е → изпълнява се
  там; не е → продължава по правата; нито едното → СПИРА (не умира).
- Записът стои в опашката, докато не стане възможен (като джойстика,
  която я държиш), или докато не го препишеш с нов натиск.
- Натискане по средата на клетка НИКОГА не връща и не чупи плъзгането.
- Стена = само спиране. От стени не се умира (както в оригинала).
- Само дух те хване = край.

## Духове
Същата матрица, същите правила. Стъпват само по отворени клетки —
никакви диагонали и „летене“. Далеч: 80 % шанс за стъпка (60 % върху
точка). На разстояние ≤ 14: пълна скорост по BFS. Спреш ти — спрат и
те (спират с часовника). Раждат се зад гърба, извън погледа: 2 от старт
+ по 1 на 80/150/200 полета (макс 5).
Хващането е НЕПРЕКЪСНАВАТО: проверяват се двете траектории вътре в
интервала (под 0.66 клетки = край). Затова челното разминаване и
обратният завой към преследвач убиват — няма минаване един през друг.

## Управление
- Бутон ◐ / ← A — запис: завой наляво. Бутон ◑ / → D — запис: надясно.
- Два последователни натиска на един бутон = 180° назад.
- Стоиш пред стена: два бутонa = обратен, един бутон = нов завой —
  изпълнява се, щом стане възможно.
- Интервал / R / клик = старт или рестарт.
- Скорост: 780 ms/поле → 420 ms/поле с напредъка. Цел: 220 полета.
- Долен ъгъл: мини-карта = самата матрица (виждаш духове зад гърба си).
- Има записана посока = жълт индикатор „ЗАПИС: …“ долу вдясно ОТ МИГА
  на натискането — веднага се вижда, че играта е приела бутона.

## Завладяване
Това е твоят собствен лабиринт. Играеш сам в него и целта е да го
завладееш. Успееш ли, лабиринтът става твой.

Как да го пуснеш:
1. В папката на играта пусни `PAC_PORT=8776 node net-server.js`.
2. Отвори http://localhost:8776.
3. В менюто натисни **MY MAZE**.

За проба можеш да отвориш http://localhost:8776/?cool=40. Тогава
изчакването след неуспешен опит е 2 секунди вместо 30.

Правилата:
- В четирите ъгъла има по една кула. Победа = вземаш и четирите кули и
  изяждаш всички точки.
- Хване ли те дух, опитът пропада. Чакаш 30 секунди и започваш отначало
  в същия лабиринт, с всички точки и кули на място.

Презаредиш ли страницата, получаваш нов лабиринт. Засега нищо не се
пази на диска. Това ще стане, когато има вход с име и парола.

## Техническо
- Движението е дисплей-независимо (часовникът е по време): requestAnimation
  Frame е основният часовник; watchdog на setInterval помпа на ~25 fps,
  когато rAF мълчи >600 ms (скрит/замразен прозорец). try/catch пази
  веригата от renderer грешки.
- Тестово гърло `window.__PAC`: init/tick/turn/blocked/nextDir/stepWorld/
  setPos/snap/ghostsRaw (последните три само за тестове). Пробата
  `probe-lag-ghosts.js` е в `_quarantine-2026-11-08/` (мъртва: гръмна още
  при зареждането на ядрото); живият контрол на лага е в .py гейтите,
  най-вече test-rejoin-slow.py.

## Тестове
Живите тестове са в `test-b0/` (`node --test test-b0/<файл>.test.mjs`, по
един файл; браузърните `.py` през `_v9-work/pw.py`). Старите тестове и
проби в корена (test-arena.js, test-bot3.js, test-net.js, test-rooms.js и
др.) са изтрити на 2026-11-29: игра и сървър не ги ползваха. Бележките по-долу
са история и още ги споменават.

## Gates update (3 Nov 2026, late-join v1 complete)

- `node test-rejoin-page.js` (~40 s): the REAL page script in a vm + PageWS
  wrapper. R1: browser refresh at tick 2250 cascades to 2600, tick-hashes
  equal the players, hero=-1 (observer). R2: poisoned snapshot = blind
  canary, watcher stops with a banner. Room codes in tests: UPPERCASE.
- Page now handles "C" (bundle -> observer catch-up, refused -> banner);
  lobby running rooms get a clickable "наблюдавай" button. Server bundles
  need a RELAY RESTART to go live (a relay predating the code has no
  late-join at all — that was the observed "refresh cannot rejoin").
- Full green pack: test-arena, test-hydrate, test-hydrate-net,
  _probe-catchup, test-net, test-rooms, test-render-smoke, test-rejoin-page.
  test-loopback/test-resume stay calibration-red (pre-existing, A/B proven).

## Gates update (5 Nov 2026, hotjoin v7 + packaged 3p chain)

Playwright gates (real headless Chromium, each spawns its OWN relay —
kill by PID, never by name; venv python per the playwright-mcp skill):

- `test-rejoin-url.py` (relay :8797, PAC_RESUME_MS=2000, PAC_LOBBY=800):
  network boots straight FROM the link `?room=CODE[&seat=N]`, no modal,
  no harness hooks. S1 pair + BACK-by-link on seat 1 after a hole;
  S2 seatless link = observer; S3 bad `?seat=9` = clean banner, room lives.
- `test-rejoin-slow.py` (relay :8798, PAC_LOBBY=6000): 1250 ms round-trip
  tier via a WS wrapper (independent per-direction FIFOs). Slow trio from
  the start + slow BACK land without desync; room pace drops to ~4.5 t/s
  (staleness absorbs lag).
- `test-3p-chain.py` (relay :8795): the packaged e2e_3p chain — three by
  link (one slow), fast drop, window expiry, slow BACK, then the game
  CONTINUES with three heroes on the map plus a mid-chaos observer;
  cross-pair hash compare (A/C/D). Green x2, 0 divergences, pace ~2.1 t/s
  with TWO slow tabs (room speed = slowest pipe, expected).

Run pattern: `cd` into the project, `PAC_TEST_PORT=<free port> <pw-venv>/bin/python3 <gate>`;
page is served from disk by your relay — HARD-reload browser tabs (Cmd+Shift+R).
`?seat` links: within the resume window = shared pause + resume; after it =
BACK (zeros until the shared tick, then live entry).

## Gates update (6 Nov 2026, hotjoin v8 — Model E verified on latest code)

Full re-run on the 5 Nov edited files (relay restarted first — staleness
rule). ALL GREEN: test-arena 12/12, test-hydrate, _probe-catchup (rewritten
contract below), test-net 6/6, test-catchup, test-hydrate-net,
test-layer-chain, test-rooms, test-rejoin-page, test-hotjoin-unit (4 seeds,
bit-identical), and on real Chromium: test-hotjoin-e2e x2, test-rejoin-url,
test-rejoin-slow, test-3p-chain.

- `_probe-catchup.js` test 7 = NEW CONTRACT: dense-but-short archive is
  VALID (relay records every code incl. 0); only HOLES reject. The vacancy
  reference kills the vacant hero before his first step — "alive hero with
  no input" is not a vacant chair and gives a false-red trace.
- `test-hotjoin-e2e.py` (own relay): real joiner takes a vacant seat by
  `?seat=N` and presses. P3b IDLE phase: joiner waits 140 room-ticks
  (gate reds under 25) — kills join-time vs input-time pinning; pairs
  AvB/AvD/BvD 83/81/81 shared hash-ticks, 0 divergences.

## Preset maps track (6 Nov 2026, weave-50x70 shipped)

- `mazes/weave-50x70.txt` = first 50×70 PRESET (ring orbits + lattice
  corridors + center ghost house with 4 castings + 4 corner energizers,
  checkerboard dots, 835 total). `?maze=weave` alias in MAZE_FILES;
  `?maze=weave-50x70` also resolves. Link equality rule unchanged.
- `gen-weave.js` = generator + the deterministic VALIDATOR (uniform rows,
  all dots BFS-reachable from P, every G has an open neighbor, P-G
  manhattan >= 10). Validator gates generation: a bad layout never ships.
  Dot-key layout is x*1000+y — decoding it flipped (x<->y) fakes 152
  "unreachable dots"; the map was fine, the checker was wrong.
- Winnability INFO (not gates): bot3 v6 on weave 2W/2D/0TO at 25k ticks,
  avgPct 99.8 (full drain; deaths are endgame attrition, no starvation);
  control pacman-28x31 2W/2D, avgPct 74. `probe-preset.js` runs any file
  (env MAP/SEEDS/MAXT).
- VC smoke on live relay :8766: paired `--vc=2 --map=mazes/weave-50x70.txt`
  — maze hash identical, 346 H-comparisons, 0 divergences. VC `--vc=1`
  needs a real browser for the second seat; pair-vs-page cross stays with
  the playwright e2e files.
