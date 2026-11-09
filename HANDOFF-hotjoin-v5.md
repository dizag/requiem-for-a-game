# HANDOFF-hotjoin-v5 — откъде продължаваме (2026-11-05)

Задачата на Adit: влизане по всяко време, до 16 места, излизане/връщане
когато си искат. Модел ПРИЕТ: по картата ходят само реални играчи;
spawn-координати задаеми (после и телепорти). Пълна маса с пасивни
герои — ОТХВЪРЛЕН.

## Свършено (тествано, без регресия)
1. MAXN/PAC_N default 16 (net-server.js:33); URL @N cap 16 (.html:187).
2. net-server.js resume-ът приема и ИЗТЕКЛИ седалки: back mode
   (resume/free seat → bundle + BACK broadcast; от ~line 355, BACK блок
   ~408-422; pushLog BACK). Пауза няма — edge-wait по LS.
3. net-lockstep.js: BACK handler в onMs (~line 276) — измества out.to
   (дупката става с краен тик) + retiring.delete. LS структурата
   already supports bounded out {from,to}.
4. test-rejoin-page.js: добавен R3 сценарий (долу в runner-а, ~417) —
   ПЪРВИЯТ гейт, който иска връщане, не само наблюдател.

## Доказателства
- R1/R2 green след промените. R3 ЧЕРВЕН с точна причина: страницата
  праща join като чужденец → observer. Тестът НЕ може да Search
  седалката — identity е само в паметта на таба (zero-disk).
- Резултатът е от test-rejoin-page с PAC_RESUME_MS=1000 (бърз прозорец).
- Relay :8766 рестартиран с новия код (_relay-0511c.log).

## Останали 3 неща (одобрени от Adit)
1. ?seat=N URL параметър → netStart изпраща {t:"resume", room, seat}
   вместо join. Инфраструктура ИМА: netStart opts.resumeSeat (.html:190),
   изпращането на resume вече съществува (.html:198-203), само никой не
   го подава през URL. URLSearchParams примери: .html:713,746.
2. Hero revive при back: помпата убива завинаги при retiring
   (.html:666-668, alive=false заобикаля respawn-а на ядрото!). BACK
   изтрива retiring в LS, но hero-т в света е мъртъв от snapshot-а →
   трябва при BACK/pump да стане alive отново (или да се остави на
   rest-цикъла — ПЪРВО да се провери как rest работи за херои).
3. R3 да озеленее: сценарият съществува (scenarioResume,
   test-rejoin-page.js:251-410, opts {port:8901, gapMs:1600}); сега
   вика с expect "resume като играч" + hero===1.

## Команди
- Gates: node test-rejoin-page.js; node test-hydrate-net.js;
  node test-net.js; node test-hydrate.js; node test-layer-chain.js
- Бърз back-прозорец: PAC_RESUME_MS=1000 node test-rejoin-page.js
- Relay:_port 8766, exempt за рестарт; debug: /debug, /drop?room=X&to=1&n=8

## Рискове, които НЕ са проверени
- Допускането, че long gap (до 2000 кода) се фетчва наведнъж без
  разсинхрон — R2 мина 350; back e до 2000. Мерене, не вяра.
- 60-секундният edge-wait като единствен cap при back (trollfreeze
  вектор) — твърде бавният завръщащ замразява стаята за до 60 s.
- Бокл в коментари: "PAKI"/"NULLИТЕ" в net-server.js/net-lockstep.js
  (латински букви, трик против цензура на предишни модели) — оправят
  се при редакция, не са код.
- Стая, обявена @16, но стартирала с по-малко: doStart свива N до
  дошлите → няма свободни места за hot-join. Неразрешено (нужен е
  declare-силен seat model или addHero via JOIN).

Файлове: DESIGN-hotjoin-v1.md (протоколът), HANDOFF-resume-v4.md
(долната секция = тази сесия). Паметта е пълна (2152/2200) — тази
карта е вместо нея.