# HANDOFF late-join v1 — state transfer за единния свят (2 ное 2026)

Resume line: „прочети HANDOFF-latejoin-v1.md и продължи от стъпка <X>".
Предишни handoffs: HANDOFF-fright-v4.md → HANDOFF-fright-v3.md →
HANDOFF-maze-config-v2.md (физиката/мрежата са описани там + в skill
pacman-scroll-maze-core — ALWAYS load skill-first).

## 0. Какво е ВЕЧЕ проверено (не реходя това)

- `test-catchup.js` PASS: пълен реплей от T0 = бит-идентичен; 20k тика = 57-60 ms.
  1/29 дупки се „само-заличава" и е НЕВИДИМА за хашовете → HARD RULE:
  непълен архив = ОТКАЗ на входа, никога zero-fill.
- `_probe-hydrate.js` PASS 10/10 конфига (6 арени + 4 фикс. карти, сверка
  тик-по-тик до края): state-transfer (snapshot+tail) е.bit-identical.
  `_hydrate-core.js` = ДОКАЗАН форк с dump/load (експериментален, не production).
- Размер: 0.61–1.18 KB gzip пълен snapshot (целият свят + актьори + RNG).
- КЛЮКОВИ ФАКТИ: RNG позицията (seed + брой rnd-извиквания) ЗАДЪЛЖИТЕЛНО в
  snapshot-а — без нея духовете divergват (~130 тика); отместване +1 тегене се
  ВИЖДА от tickHash (гарелът не е сляп). snapshot()/tickHash() формите са
  ЗАМРАЗЕНИ — не мърдат (seed-pinned калибровки съществуват).
- Документ на протокола: MECHANISM-late-join.md (§7 = експеримента, §5 = WoW/GTA).
- Invariant на проекта: production ядрото е „immutable" за експерименти;
  промяна по него става САМО с доказан gate. Преди editing: копие
  `_archive/pacman-core-pre-hydrate.js`.

## 1. Стъпка A — production serialize/restore в pacman-core.js (субагент 1)

Да се добавят В `pacman-core.js` (production, UMD, shared page/node):
1. Брояч на rnd-извикваният: wrap на mulberry32 (или Math.random) върху СЪЩАТА
   последователност — броячът само брои, НИКОГА не мърда тегенета; seed-
   калибрираните сценарии не трябва да мръднат.
2. `w.serialize()` — пълен restorable snapshot: seed, tick, state, msg, ct,
   loopErr, gsI, spawnQueue, dots (Set→масив С РЕД на вмъкване!), energ (пак),
   герои {x,y,h,want,moving,rest,alive,done,score,side,inWall,pow,camTarget,
   lastTurnDir,bacc}, духове {x,y,h,moving,rest,eaten,side,inWall,bacc,ci},
   rndCalls. (Референтен доказан код: `_hydrate-core.js` dump/load +
   `_probe-hydrate.js` — ползвай ги като златен стандарт, не преизмисляй.)
3. `w.restore(str)` / или createWorld({fromState}) — възстановява СВЕТ ОТ СЪЩОТО
   ЯДРО: нов mulberry32(seed), бързо превъртане до rndCalls, set-овете с реда,
   after-substep пауза (tick-граница; frt/sct се препресмятат per substep — не
   се сериализат).
4. Gate (НОВ файл `test-hydrate.js`, production-версия на `_probe-hydrate.js`):
   а) двойка реплей-срещу-реплей (детерминизъм, шаблонът от skill-а);
   б) реплей-от-0 срещу restore+tail — бит-идентичност ≥200 тика опашка,
      конфигите: арени seed 4242/777/20261102 (JOIN 10k-40k) + pacman-28x31
      (JOIN-ът е СПРЯМО реалния край на играта ~5.5k-11.5k, не фиксиран!);
   в) сляп-гарел: restore с rnd+1 и с разбъркан dots-ред → gate-ът ТРЯБВА да
      гръмне (ако проверката не вижда — тя се оправя, не се мърда физиката);
   г) регресия: `node test-arena.js` + `PAC_LOBBY=800 node test-net.js` +
      `node test-catchup.js` — без нови червени (KNOWN-RED списъкът е в
      skill-а: test-loopback/-resumeHave stale budget caps).
   д) `node test-render-smoke.js` — страницата ancora зарежда ядрото.
5. НЕ се пипат: net-lockstep.js, net-server.js, html-а (това е стъпка B).
6. Доказателство в отговора: пълните изходи на test-hydrate + gate-редовете.

## 2. Стъпка B — relay + lockstep (субагент 2, след A)

Идея (MeCH §7 P3-lite): релето държи headless референтен свят per room
(authority = ядрото; truth си остава архивът), влизащ получава
`{t:"C", snap@T0, tail T0→commitTick, commitTick, seed, map}` →
catch-up извън RAF (един sync-цикъл, ~60 ms @20k тика) → live от commitTick;
H-проверките тръгват ЧЕД catch-up-а (по време на каска: мълчат).
- net-server.js: раждането на референтния свят при старт на стая; при join
  насред рунд: bundle от snapshot + tail ОТ АРХИВА (двата вървят заедно —
  валидни само заедно); дупка в tail-а → ОТКАЗ (reply `{t:"C",refused}`).
  Сега join при round>0 се отбива с „рундът тече" — това се замества.
- net-lockstep.js: execTickStart (днес закачен на 0); прилагане на bundle-а
  преди live-цикъла; mismatch след = същият netDead път, без мълчалив свят.
- Измерения: размер на bundle-а при 20k-тикхова стая (очаквано <40 KB gzip
  total); време на каска (бюджет: <1 s на mid-range телефон — цел, не gate).
- Gates: нов сценарий в test-net (или `test-hydrate-net.js`): VC двойка свири,
  VC3 влиза на тик ~15000 → после ТРИТЕ тик-по-тк hash-ове съвпадат ≥100
  сравнения на равни тикове + играта продължава; контролен сценарий:
  развален bundle (1 байт) → влизащият е flagged (гарелът червен!); съществува-
  щите test-net сценарии А-F без регресия. Test-transport: per-channel FIFO
  (pitfall #1 от skill-а), process.exit() в края (pitfall #4), свой порт.
  Restart на relay-а след editing (stale relay = фалшива диагноза).
- Доказателства: gate-изходите + размер/време числа.

## 3. Стъпка C — после (НЕ сега)

Безкрайни стаи (case-B от MeCH): cap на tail-прозорците (checkpoint-поток),
P3 scaling (релето спира да е тръба → авторитет per регион), late-hero spawn
(сменя актьори насред run — първо двойно-реплей харнес, риск: цели на
духовете/tickHash), единна макарона от региони. Изисква се NOVO решение на
Adit преди код.

## 4. Правила за субагентите (задължителни в brief-ите)

- Skill-first: прочети skill pacman-scroll-maze-core (SKILL.md под
  ~/.hermes/skills/gaming/) ПРЕДИ всего.
- Никакви рестарти на неговите/services (MTPLX/Neo4j/VM-и); test-relay-ът е
  собствен процес на свой порт.
- Не презаписва променени артефакти — версии с номера / _archive копия.
- Доверието е в gate-овете, не в моите думи: всеки gate се ПУСКА, изходът се
  лепи в отговора; „направих го" без изход = не е направено.
- Ако се блокира — спира и докладва честно, не импровизира заобикалки.

## 5. Момент на snapshot-а на này сесията

Верига: [A: core hydrate + test-hydrate] → [B: relay+lockstep catchup].
Макс 1 субагент едновременно (политика на собственика). Ако A се провали —
ръчна намеса, не B-по-погрешно-А. Преди A: бекъп на core-а в _archive/.
## 6. Статус СЛЕД стъпка C (2026-11-03)

- Стъпка C ГОТОВА: страницата обработва "C" бундъла -> наблюдател без
  седалка (HERO=-1, клавишите са noop, R = презареждане). LS-изглед в
  createWatcher (me/N/hIn/ownH/status/frame/advance/onMsg) — помпата runNet
  работи без копие; sync каскада stepReady(3000) при пристигане.
- НОВ ГЕЙТ: test-rejoin-page.js — реалният скрипт на страницата в vm +
  PageWS wrapper. R1 чисто догонване 2250->2600 с еднакъв hash с играчите;
  R2 отровен snapshot (сляп канарец). СТАИТЕ В ТЕСТА ТРЯБВА ДА СА ГОЛЕМИ
  БУКВИ: страницата прави room.toUpperCase(), а играчите пращат каквото е
  дадено — малка буква = различна стая.
- Остават: P2 resume (връщане КАТО играч със седалка, не наблюдател);
  лобито е сива стая за running (наблюдение по код / директен линк);
  наблюдателят не мести камерата си — козметика.

## 7. СЛЕДВАЩА ЦЕЛ: P2 player-resume (отворена от собственика 2026-11-03)

Собственикът каза: наблюдателският режим е ок, но НЕ го задоволява —
искащият се връща играч да влиза ОБАТО ВЪВ СВОЯТА СЕДАЛКА, не като зрител.

Какво е влязло дотогава (НЯМА да се преписва):
- Core hydrate + bundle-и (snapshot + tail), gates test-hydrate/-net.
- Наблюдател: C-клон в страницата, LS-изглед в createWatcher, бутон
  „наблюдавай" за течащи стаи в лобито. Gates test-rejoin-page (R1/R2).
- Живият релет е презареден с новия код на :8766 (старото предлизаше
 症状 „клик -> меню": нямаше какво да прати).

Какво да се направи (посока, не догма — Собственикът иска проверка първо):
1. Релокацията на играча СЕГА минава като наблюдател. Истинският му път
   (стар resume) е изключен някъде в pages/net-късите — ПРВО да се
   възпроизведе и начертае наHalf лист: къде се губи седалката му.
2. Идентичност: nick НЕ стига (z2 и z2#2). Нужна е връзка socket->seats:
   при затваряне седалката да НЕ се затваря веднага, а да чака
   {t:"resume", seat} до N сек; след изтичане — дупка както досега.
3. Страницата: след hydrate + catch-up HERO = неговият стол; клавишите
   да пратят САМО от tickNow (стар H = десинх); ownH празен на start;
   alarm-ът чете ls.hIn — без Map-а pump-ът крашва (вечеKNOWN).
4. LS: createLock е само от тик 0; резюмиращият играч TRBВА lock-от-
   средата-на-потока (snapshot -> own-седло) — това е най-големият
   неизвестен, там да отиде вниманието ПЪРВО (проблеми с peer-въвеждането
   на другите играчи също там).
5. Тест-план: R3 в test-rejoin-page — реална страница като ИГРАЧ:
   reload@2250 -> resume -> първи input@2601 -> hash-ите на ТРИТЕ
   клиента остават равни; после вариант „умрял преди reload" (спрял
   heroes-ът трябва ДА ВЪЗСТАНОВИ правилно — inerting-from, вж.
   test-hydrate-net S3). Стаите в тестове: ГОЛЕМИ букви.

Правила, които важат и нататък: никой физически revert заради червен
тест; доверие само на пуснати гейтове с лепен изход; макс 1 субагент;
не презаписване на променени артефакти (версии с номера); нов релет =
рестарт, после hard reload (Cmd+Shift+R) — cache-ът на скриптовете уже
е хапал време.
