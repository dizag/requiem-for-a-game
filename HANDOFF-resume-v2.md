# HANDOFF-resume-v2.md — 3 Nov 2026 (замества HANDOFF-fright-v4.md като най-нов по мрежовата линия)

## Свършено (Етап 1 от DESIGN-layers-v2.md) — всичко верифицирано, не само написано
1. Идентичност = per-tab CID **само в паметта** (без localStorage). sessionStorage отхвърлен
   (тест браузерите нямат sessionStorage; маркерът `sessionStorage.lacks("pac:cid")` трябва да остане false).
2. reload = пълен reset на света + авто-възстановяване чрез `{t:"resume",seat}` — тествано в реалния
   Chromium (не само в vm sandbox).
3. Join към течаща стая без претенция за седалка = наблюдател (няма повече "убита" страница);
   reclaim на седалка минава само през resume-пътя.
4. Нулев диск: НИКОЙ localStorage/sessionStorage в кода — и никът е само в
   паметта (променливата NICK); vm sandbox-ът на test-rejoin-page вече няма
   localStorage shim (оглежда browser договора). Капацитет на bundle-а вдигнат
   (snapshot + опашка до 2000 кода, maxListeners 60) — реплей до
   2600 тика отнема ~2.5 s (преди: примка/крах).
5. Relay restart-нат след редактите; _repro-tabs и test-net вдигнати на свеж релей.

## гейтове към края на сесията (всички ЗЕЛЕНИ)
- `_repro-tabs.js`: T1 (двоен reload) ЗЕЛЕНО + T2 (нов посетител) ЗЕЛЕНО.
- `test-net.js`: 6/6 сценария, 0 дивергенции (вкл. E/F drop).
- `test-rejoin-page.js`: R1 PASS (2 tabs, 81 сравнения, 0 diverge) + R2 PASS (отровен снимка-капан).
- `test-drop-2tab.py`: S1 drop без reload (уисянето видяно · resume мина · тик 132→382/383 ·
  76 общи тика, 0 дивергенции) + S2 нов посетител = наблюдател, играта живее. Собствен релей :8799.
- Началото на HANDOFF-fright-v4.md (arena ботовете) не е засегнато от тези промени.

## Следващи стъпки (Етап 2 по DESIGN-layers-v2.md)
1. Layer kinds STATIC/DERIVED/EVENT/LIVE в join-веригата: manifest → липсващи layer-и →
   checkpoint → catchup → lockstep. Seed-only е валиден само докато всички state е от един
   mulberry32 поток; при preset/map files manifest-ът задължителен.
2. Наблюдателят да не е с pick 0 завинаги — обсъди с Adit (наблюдателските hero-и към NULL_HERO
   или специален observer-код).
3. Статус лентата (probe net.stat) да различава: реплей-къс, кеч-ъп, live.
4. Recalibrate stale-каповете в test-loopback/test-resume ЕДИНСТВЕНО с knob-off A/B (правило от skill-а).

## Капани (платихме ги с часове)
- vm sandbox няма sessionStorage — vm тесто НЕ доказва браузърното поведение; затова真实 gate-ът е
  Playwright (test-drop-2tab.py), vm-ът е само бърз sanity.
- Скриптиран „gameplay" без истински browser = фалшификат (правило на Adit 3 Nov); скриптираният
  input в Playwright остава валиден само ВЪРХУ истински страници.
- Доказателство за самоличност = сървър логът, не wire-снипшот на клиента.
- Стар релей = стар протокол: `ps -o lstart=` vs mtimes преди всяка диагноза; restart на :8766 след промени.
- PAC_LOBBY=800 за test-net; sub-second lobby сам стартира SOLO и всяко закъсняло join е "течаща стая".

## Файлове
`test-drop-2tab.py` (нов browser гейт), `_gate-repro.log`/`_gate-net.log` (свежи зелени логове),
`DESIGN-layers-v2.md` (архитектурата), `HANDOFF-fright-v4.md` (старата линия), pacman-scroll-maze.html
(самоличност в паметта + auto-restore), net-server.js (resume-пътят), test-rejoin-page.js (R1/R2).

Resume line: „прочети HANDOFF-resume-v2.md и продължи от стъпка 1 (Етап 2, layer kinds)".
