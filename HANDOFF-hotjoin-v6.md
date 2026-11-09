# HANDOFF hotjoin v6 — Stage B: протоколът Е ЖИВ, R3 ЗЕЛЕН (2026-11-05)

## Какво е готово и ДОКАЗАНО (тест гейт зелен 0 проблема)
`PAC_RESUME_MS=1000 node test-rejoin-page.js` → R1 PASS, R2 PASS,
R3 PASS: „resume като играч · hero=1 · keys след кацането · без
дивергенция до тик 2599“. Двата scripted играча и.vm-страницата
(реалният код на страницата!) минават дупка→връщане без нито един
разминаващ се H-хеш.

## Архитектура на BACK-протокола (как работи сега)
1. Играчът угасне → прозорец resumeMs → след него седалка в r.free,
   V-съобщение с обявени нули (правилото), game-ът ПРОДЪЛЖАВА с нули.
2. Nov client с {t:"resume", seat} върху СВОБОДНА седалка = BACK режим:
   server изпраща bundle (snapshot+опашка+refXhashes) + resumeAt=backAt
   (= maxT+25) + broadcast {t:"BACK", seat, from:backAt} на играчи и
   наблюдатели. (Старият „refused: slot closed / observer“ пътекът
   изчезна — observer fallback само за без-seat late join.)
3. КЛИЕНТски resume: replay [T0..C) с килиане на hero на обявения tick;
   НЕ се плейват повторно [C..R) — live stream ги носи; собствената
   седалка НЕ влиза в ls.out (жива от R); reviveAt[seat]=R.
4. LS: ls.outTo (краен тик на дупката) + ls.reviveAt; outAt =
   bounded. Закъснял BACK (back<=execTick) = ls.desync (отрова, не
   кърпа). Watcher-ът (net-catchup) има СЪЩИТЕ outTo/reviveAt/BACK.
5. Помпите (страница + harness + watcher) при T===reviveAt:
   heroes[seat].alive=true, moving=false — symmetрично на retiring-kill.
   Хаш-проверките при replay (refH) и live (H /5 ticks) държат.

## Ключови изводи (да не се повтарят грешките)
- ls.out = Map seat->tick, НЕ {from,to}! Първият BACK handler беше
  no-op точно затова. Винаги проверявай фактическата форма.
- Harness-ните playerni копия трябва ДА КИЛИНГВАТ/ВЪЗКРЕСЯВАТ —
  верността на харнеса е условие, не детайл.
- Дупката [C..R) не се реплейдва — live stream я доставя; else
  разминаване с това, което live-ът е executirал.
- Собствената седалка на връщащия: изключи от ls.out/retiring —
  иначе input-ите му се игнорират.

## ОСТАВАЩО (следваща стъпка)
A. UI entrance за истински browser: ?room=CODE&seat=N при start да
   вика същия resume път (в harness става през __open(...,{resumeSeat})).
   Проверить ПЪРВО сигнатурата на netStart (=line ~174; resumeSeat се
   чете ОТ opts или ОТ URL — не е потвърдено!) и къде Pages-init
   създава първия свят (~line 720 URLSearchParams е за map-параметри,
   НЕ за мрежа; auto-start от URL за мрежа НЕ съществува).
B. Restart на relay:8766 с новия код — НАПРАВЕНО (_relay-0511d.log).
C. Бавен клиент реален browser (1250ms tier) + 3+ играча с BACK =
   след A.
D. e2e_3p_browser.js опакетва self-hosted b2b с правilen resume.

## Файлове, допипани този round (всички синтаксис-чисти, тест зелен)
net-lockstep.js (outTo/reviveAt/bounded outAt/BACK fix),
net-catchup.js (isto za watchera + BACK branch), net-server.js
(BACK broadcast + resumeAt + watch-guard + margin 25),
pacman-scroll-maze.html (pump revive · resume skip-own-seat ·
open(code,url,opts)), test-rejoin-page.js (R3 жив · __open opts ·
keys seed след gap · kill/revive дaвайде копия), HANDOFF-hotjoin-v5.md.
Релей: :8766 с НОВ код (RELAY_UP проверено).
