#!/bin/zsh
# _v9-work/holdrun.sh — латентна мрежа за П1 (държа само V/BACK).
# Въпросът: ако един ветеран научи „не чакай този стол" със закъснение,
# светът се Различава ли (разлика в tickHash), или само алармата мърда?
# Задължително е детерминистично: единствената цел е да се види механизъм.
R=/tmp/holdrun; mkdir -p $R
run() {  # $1=tree  $2=from  $3=hold  $4=label
  echo "=== $4  (от тик $2, задържани $3 тика)"
  if [ "$1" = now ]; then
    PAC_HOLD_FROM=$2 PAC_HOLD=$3 timeout 120 \
      node /Users/dizag/projects/pacman-scroll-maze/_v9-work/probe-scope.js >$R/o.txt 2>&1
  else
    (cd $R && NODE_PATH=/Users/dizag/projects/pacman-scroll-maze/node_modules \
       PAC_HOLD_FROM=$2 PAC_HOLD=$3 timeout 120 \
       node /tmp/baseline/_v9-work/probe-scope.js >$R/o.txt 2>&1)
  fi
  echo "  изход: $(grep -o 'PROBE [A-Z]*.*' $R/o.txt | head -1 | cut -c1-90)"
  echo "  кадри: $(grep -o 'входен кадър: [0-9]*' $R/o.txt | tail -1)  хешове: $(grep -o 'tickHash (само тук светът Е различен): [0-9]*' $R/o.txt | tail -1)"
}
for f in 153 180; do
  for h in 30 60; do
    run now $f $h "СЕГАШЕН от=$f задържане=$h"
    run before $f $h "КОНТРОЛА от=$f задържане=$h"
  done
done