#!/bin/zsh
# _v9-work/checkall.sh — целият node пакет наведнъж, последователно (някои
# проверки вдигат собствено реле на порт, затова не наведнъж).
# Изход: ред на проверка + накрая списък на червените.
# Папката на проекта = родителят на _v9-work (работи и в pacman-conquest).
cd "${0:A:h}/.." || exit 1
R=/tmp/checkall-conquest; mkdir -p $R; : >$R/summary.txt
# Легендите test-loopback/test-resume са в legacy/ (пенсионирани 2026-11-05,
# виж legacy/README.md): sync-критерият им е бил зелен във ВСИЧКИ runs, червен
# е само бюджетът «доиграй до N тика» след v3-block. Не се пускат оттук —
# изискват пренасочени path-и. Живият пакет е FILES-ът, 25 гейта.
FILES=(test-pacman.js test-net.js test-dual.js test-hotjoin-unit.js
       _probe-catchup.js test-catchup.js _probe-hydrate.js test-hydrate.js
       test-hydrate-net.js test-layer-chain.js test-rooms.js test-arena.js
       test-bot3.js test-rejoin-page.js test-render-smoke.js test-win.js
       _v9-work/probe-take-seat.js _v9-work/probe-reseat.js
       _v9-work/probe-scope.js _v9-work/probe-seatpick.js
       _v9-work/probe-arch.js test-conquest.js
       _v9-work/test-conquest-net.js _v9-work/test-conquest-replay.js
       _v9-work/test-conquest-closeout.js)
for f in $FILES; do
  [ -f "$f" ] || { echo "НЯМА ТАКАВ: $f"; continue; }
  timeout 300 node "$f" >$R/out.txt 2>&1
  code=$?
  if [ $code -eq 0 ]; then s="зелен"; else s="ЧЕРВЕН (изход $code)"; fi
  # червените детайли: последният red-ред или изключението
  det=$(grep -oE "(PROBE|ГРЕШКА|Error| error)" $R/out.txt | head -1)
  echo "$(printf '%-32s' $f) $s $det" | tee -a $R/summary.txt
done
echo ""
echo "червени:"; grep ЧЕРВЕН $R/summary.txt || echo "  (няма)"