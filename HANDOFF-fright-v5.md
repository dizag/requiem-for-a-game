# HANDOFF fright/balance v5 — винируемостта на default арената ДОКАЗАНА (2026-11-06)

Продължение на HANDOFF-fright-v4.md. Темата "scatter/неоси/прагове" от v4 е
ЗАТВОРЕНА. Останаха само preset-мапите (друг track).

## Какво приключи този рунд

1. **Пробата "арената твърда ли е?" — ОТГОВОР: НЕ е.**
   `probe-balance8.js` (нов): SOLO с bot3 v6 (калибриран върху генераторa),
   MAXT=25000, 20 seed-a (s*7919): **WIN=10 DEAD=9 TIMEOUT=1, avgPct=88.1,
   avgT=16188** → `_b-bal8.log`. Раншният WIN=0 от bal7 беше от слабия bot2
   (фиксирано-картовата ера) — не валиден мерник за трудност.
2. **DUO двойка bot2 x2:** WIN=0 DEAD=4 TIMEOUT=16, avgPct=68.7 →
   `_b-bal8-duo.log`. Два seed-а (s6, s11) с ~0% ядени точки = bot2
   гладува в flee-джобове. Това е СЛАБОСТ НА БОТА, не на арената: 0
   loopErr, 0 неоси. Ако някога трябва дуо-мерник — нужен е duo-capable
   bot4, не промяна по трудността.
3. **Пълен green run на fright-гейтите ВЪРХУ сегашния core** (edit от
   3 Nov 19:58): test-pacman ВСИЧКО ЗЕЛЕНО; test-arena 12/12; test-dual
   exit 0 — 16/16 replay-а бит-за-бит и **неоси 0** навсякъде (5-те FAIL-а
   от v4 са минало — resumeCheck фиксът ги погълна). Лог: `_b-fright-gates.log`.

## Стари притеснения, които са ВЕЧНЕ НЕвярни (да не се повтарят)

- "Default плътност 0.3 → 0.15" — въпросът е бил невярно формулиран:
  core-ът Е ВЕЧЕ с default density **0.15** (pacman-core.js, ред ~117;
  мерено: dots0 233-479 на game при 50x70). `?dots=0.15` е
  ИДЕНТИЧЕН по подразбиране; `?dots=X` е самото override-ващо число.
  readme/skill-ът имаха остарялото 0.3 —skill-ът е поправен същия ден.
- Win-COUNT прагове: стандартът е ЦЯЛОСТТА (0 неоси/0 deadlock), победите
  са INFO. 10/20 и 13/20 победи при целта ≥15/20 не са регресия.

## Gate-команди (cwd = проекта)

    node test-pacman.js && node test-arena.js && node test-dual.js
    MAXT=25000 node test-bot3.js 20          # 13/20 победи, 0 нарушения
    MAXT=25000 SEEDS=20 node probe-balance8.js       # SOLO+DUO (~15 min)
    DUO_ONLY=1 node probe-balance8.js                 # само дуо секцията

## СЛЕДВАЩО (ако разработката продължи)

- Preset-мапи по roadmap-a (единственият истински Development track,
  паралелен на balance-а). Преди каквото и да се проектва по карти:
  прочети `references/slot-world-design.md` в skill-а — обсъдените пластове
  и четирите източника на синхрон. Детерминизъм: seed+файл са
  взаимозаменяеми; нова mutable map-сържимо задължително в snapshot()+tickHash().
- По желание (не блокиращо): duo-capable bot4 за duo-арени.

## Файлове, допипани този рунд

`probe-balance8.js` (фиковете: DUO_ONLY key + правилният botCode2(w,i)
контракт — двата ботови API-а не са взаимозаменяеми: makeBot(w) връща
степ-функция, botCode2(w,i) Връща код веднага). Логи: _b-bal8.log,
_b-bal8-duo.log, _b-fright-gates.log. Продуктов код не е пипан.
