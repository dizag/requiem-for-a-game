# HANDOFF v4 — Scatter mode: НЕдовършен (stopped at стъпка 4 от v3)

Прочети първо HANDOFF-fright-v3.md. Дата: 2026-11-02. Дир: ~/projects/pacman-scroll-maze.
Този файл продължи v3. Стъпки 1-3 от v3 са ГОТОВИ. Стоим на стъпка 4 (green run + PACK-ове).

## Какво е готово (тази + миналата сесия)

1. **Scatter mode реализиран** в pacman-core.js:
   - `w.sct = (w.tick % SCTP) >= SCTP - SCTW`, SCTP/SCTW от opts (детерминистично, няма нов mutable слой).
   - `scatterMode` opt: `'walk'` (random walk) или `'flee'` (BFS МАКС разстояние от най-близкия герой, ≤24 стъпки; unreachable → random). **Flee рязко надделява** — walk даде 0 WIN-а.
   - **Нови defaults: SCT_PERIOD=300, SCT_WINDOW=140, scatterMode='flee', dotSlow=true.**
2. **Balance knobs в createWorld** (за probe-и): `respawnMs, sctPeriod, sctWindow, dotSlow, scatterMode`.
3. **dotSlow**: духът пада на ~50% скорост, докато е на точка (оригинално поведение).
4. **probe-bot2.js** (омнишънт бот v2): избягва всички близки духове, яде топъл режим, смята BFS.
5. **probe-balance2..6.js** — матрици с knob-и. **probe-balance6.js е финалният** (най-добри конфигурации).

## Числата (ДОКАЗАТЕЛСТВО за winnability)

- Преди scatter: 43–71% точки, 0 WIN. След walk: 51–83%, 0 WIN.
- **Seed-ове 12x върху фиксираната карта, bot2,Defaults-и: WIN 7/12, средно 94.3% точки.**
  (Първите 5 seed-а: 3 WIN-а — s5939 WIN t=9155 96.9%, s11879 WIN t=10669 97.4%, s23758 WIN t=10344 97.4%.)
- Т.е. fix-map-ът вече е СПЕЛИМ с добър бот → целта на v3 стъпка 2 е изпълнена.

## Състояние на гейтовете (последен пълен run,Defaults-и ВКЛЮЧЕНИ)

- **test-pacman: ВСИЧКО ЗЕЛЕНО** (G5b/G5c/G5d PASS; G4c вече минава — 229 точки събрани от бота).
- **test-arena: 12 PASS / 0 FAIL.**
- **test-dual: 5 FAIL-а — само чистотата на пътищата, НЕ replay-ът.** Replay: 16 мача, всички бит-за-бит OK.
  - Неоси: seed1=9, seed3=1, seed4=3, seed5=2, N32 seed7=46. „в стена"=0, loopErr "".
  - **ВАЖНО: същите FAIL-и идват и при scatter/dotSlow ИЗКЛЮЧЕНИ** (проверено с tmp-td-off.js) →
    не са въведени от scatter работа. Малки диагонални сегменти (≤5 mc) при центриращо
    движение; произходът НЕ е хванат все още. Подозрение: сегментите раждат от
    енерджи/убийство/респавн логиката, която местен actors на non-center позиции — НЕ е
    потвърдено! Пробва се seed 7 N32 (46 неоси), да се разпечата кой actor + коя система
    пуска неосовия сегмент.
- **test-win: 0/12 WINS** върху RANDOM ARENAS (50x70 dens 0.15). arena ≠ fix-map; там
  смъртта/заключването още я има. test-win бот-ът е по-слаб от probe-bot2.
- **test-bot3: 0 победи / 1 убит / 19 капана (от 20) — ГАТЕЛ 2 FAIL.** Същото и с knobs OFF.
  Прагът „≥15/20 победи" изглежда нереален още от v2 ерата — изисква решение:
  по-добър bot3 ИЛИ по-нисък праг, след като се реши неосите.

## СЛЕДВАЩИ стъпки (по ред)

1. **Хвани произхода на неосите сегменти** (test-dual 5 FAIL-а). Метод: в replayGate да се
   разпечатат всичките неоси сегменти с actor id + tick + предишния сегмент. После
   решение: оправяш core-а (едноосни sub-steps) или вратата (неосите са легитимен
   corner-cut при центриране? ≤5 mc, и двата края в отворени клетки).
2. **Решение за test-bot3 + test-win** върху random arenas: калибрирай прага (прагът е
   измервателен уред, не dogma) или подобри bot3 спрямо scatter flee режима.
3. **Regenerate PACK-ове** (v3-ът ги обяви за стари — snapshot форматът се промени с
   g.eaten и scatter): test-pacman PACK, test-arena 3 PACK-a, test-dual PACK.
   ВНИМАНИЕ: test-arena PASS-ва с сегашните PACK-ове?! Провери дали изобщо сравнява
   със snapshot/hash — ако е само вътрешен детерминизъм, нищо не чака regenerate.
4. **Пълен green run**: test-pacman, test-arena, test-dual, test-net (PAC_LOBBY=800!),
   e2e-arena-2tab, e2e-maze-2tab. Първо рестартирай relay; pkill преди пускане.
5. **README v3 секция (Fright+Scatter) + update skill-a** pacman-scroll-maze-core
   (flee scatter, knob-ите, числата 0→7/12).
6. Почистване: tmp-td-off.js, tmp-b3-off.js (хвърляеми копия с knobs OFF), probe-scatter-smoke.js.

## Капани

- Коментари само БГ или EN, без смесени скриптове (Adit ги хваща).
- Промяна на rnd() консумацията = hash-овете се пипат → детерминизъм OK, но goldens остаряват.
- probe-вете не са гейтове; гейтовете са test-*.js.
- terminal tool: `notify` само true/false/списък, не string „true".
- Flee scatter консумира rnd() в fallback cloneвовете — това е ПЪТНО за hash-а, не е баг.
- Не бъркай: 7/12 WIN-овете са фиксираната 28x31 карта. Random arenas (test-win/bot3) са отделенProblem.

## Файлове

Нови: probe-bot2.js, probe-balance2..6.js, tmp-td-off.js, tmp-b3-off.js,HANDOFF-fright-v4.md (този).
Променени: pacman-core.js (scatter flee/walk + knob-и + defaults).
Логи: probe-before.log, probe-after.log (walk era), probe-balance*.log.
