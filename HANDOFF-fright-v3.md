# HANDOFF v3 — Fright-механика (недовършена!) + scatter експеримент

Прочети първо HANDOFF-maze-config-v2.md (веригата на фиксираната карта е валидна).
Дата: 2026-11-02. Работна дир: ~/projects/pacman-scroll-maze

## Какво направих тази сесия (Fright, по избор (а) на Adit)

Реализирана е оригиналната Fright-механика в pacman-core.js:
1. **Паника = дериват, не нов слой**: `w.frt` се смята всеки суб-тик —
   вярно докато SOME жив герой има `h.pow > 0`. Няма нов mutable shadow
   слой — snapshot детерминизмът е запазен.
2. **Дух в паника**: не паузира, не преследва — random walk с `rnd()`
   (внимание: CONSUMES rnd → hash-овете се променят!), скорост GSPD_FRT=700 (70%).
   Героят на pow е с HPOW=1100 (бонус към speedMul).
3. **Ядене**: при допир с pow духът НЕ се телепортира надалеч — става
   `g.eaten=true` (само „очи"), лети към гнездото (пен pool) или на random
   открыта клетка ако е до героя, `g.rest=RESPAWN_MS=3000`; при rest<=0
   се подновява (`g.eaten=false`). Без pow допирът убива (включително
   безпаночно микс-състояние — `!w.frt` guard). `g.eaten` духовете са
   неактивни в двете посоки (`if (g.eaten) continue` в killCheck).
4. **Скорост**: +150 точки per изяден дух (промяната е в killCheck след
   последния ПЪЛЕН green test run!).
5. **snapshot() включва флага `g.eaten`** → hash формат се промени.
   PACK-ОВЕТЕ СТАРИ! test-pacman PACK, test-arena 3 PACK-a, test-dual PACK
   — всички чакат regenerate след финализиране на механиките.
6. **Рендер**: яден дух = само очи (тялото се skip-ва в HTML-а).

## Баланс открит (защото DOSELIH do него, не е готова игра)

- **Пробен скрипт probe-map-balance.js** (ново): 12 seed-a, фиксирана карта,
  омнишънт бот = прокси за winnability. Резултат: 0 WIN, 12 DEAD, събрани
  43–71% точки. Смъртта: 2 духа гонят на 92% безкрайно (смъртен спирален
  модел: ботът фугира с code=0/3, духове distance 5→0.6 за 25 тика).
- seed 42: ботът НЕ умира а СЕ ЗАКЛЪЧВА (60000 тика, 53/229 точки, ghost
  на diff 5 — ботът кръстосва в паника). G4c в test-pacman пада затова
  (search ≥60 точки ДО 60000 тика).
- Променен е bot-а в test-win.js: гони дух САМО при gD<=4; ghost penalty
  skip-ва по време на pow. Все още 0/6 WINS (arena + probe).

## НЕДОВЪРШЕНО — следващи стъпки (по ред)

1. **Scatter НЕ е включен!** constants `SCT_PERIOD=600, SCT_WINDOW=140` са
   добавени, но NOTHING consumes them. План: `w.sct = (w.tick % SCT_PERIOD)
   >= SCT_PERIOD - SCT_WINDOW` (7 сек разсейка на всеки 30), gate-нато в
   преследващите клонове на decideGhost/ghostStep (chase AND walk без pause?
   реши!). Тя цели да счупи смъртния спирален модел — омнишънт бот умира
   масово, играта е неизиграема без scatter.
2. Пусни `node probe-map-balance.js` преди/след scatter — търсим макар и 1
   WIN или поне по-малко смърти; целта e омнишънт probe да печели, за да е
   доказано winnability-то.
3. Решения за вземане (ако scatter не стигне): забавяне на преследващите
   след верига, задръжка на respawn, или разредено пускане (spawnChain [40,1],
   [110,1], [180,1] — 4 духа елиминират 1264-тич оцеляването).
4. Regen PACK-ове (4 броя) + пълен green run: test-pacman, test-arena,
   test-dual, test-net (PAC_LOBBY=800!) + e2e-arena-2tab, e2e-maze-2tab
   (рестартирай relay първо; правила: pkill преди пускане).
5. G4c прагът може да needs recalibration ако механиката промени топките.
6. Документация: README v3 секция + HANDOFF-v4. Skill-а вече има fix-map
   веригата; добави Fright модела при finalize.

## Константи (momentno)

GSPD=920 (USER DECISION — не докосвай dogma-ти!), GSPD_FRT=700,
RESPAWN_MS=3000, HPOW=1100, POW_MS=8000, SCT_PERIOD=600, SCT_WINDOW=140.
Тестове: `node test-pacman.js` (единствен fallback, без PACK = червено!),
`node test-arena.js`, probe-вете не са гейтове.

## Файлове, създадени тази сесия

probe-map-balance.js, debug-fright.js (debug скриптове, не гейтове),
HANDOFF-fright-v3.md (този). ПРОМЕНЕНИ: pacman-core.js (Fright + scatter
constants), pacman-scroll-maze.html (рендер на очи), test-pacman.js (play()
50 тика reset на eaten), test-win.js (бот).

## Капан, в който вече влязох

Смесани скриптове в коментари („英雄", „接触") — Adit ги е забелязал
преди; НИКОГА кирилски/латиница-със-чужди-езици-думи в коментари. Български
или английски, без калки.
