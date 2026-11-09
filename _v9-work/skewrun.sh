#!/bin/zsh
# _v9-work/skewrun.sh — детерминистично възпроизвеждане на състезанието.
# Пуща probe-scope с PAC_SKEW (П1 върви N тика зад еталона) първо по сегашния
# код, после по контролната група. Ако и двете са червени — дефектът е бил
# налице преди промените; ако само сегашният — мой е.
N=${1:-3}; S=${2:-4}
R=/tmp/skewrun; mkdir -p $R
echo "--- PAC_SKEW=$S, сегашен код:"
for i in {1..$N}; do
  PAC_SKEW=$S node /Users/dizag/projects/pacman-scroll-maze/_v9-work/probe-scope.js >$R/now-$i.txt 2>&1
  printf "%s " "$(grep -o 'PROBE [A-Z]*[^·]*' $R/now-$i.txt | head -1 | cut -c1-70)"
done
echo ""
echo "--- PAC_SKEW=$S, контрола (multiplayer-hotjoin):"
for i in {1..$N}; do
  (cd $R && NODE_PATH=/Users/dizag/projects/pacman-scroll-maze/node_modules \
     PAC_SKEW=$S node /tmp/baseline/_v9-work/probe-scope.js >$R/before-$i.txt 2>&1)
  printf "%s " "$(grep -o 'PROBE [A-Z]*[^·]*' $R/before-$i.txt | head -1 | cut -c1-70)"
done
echo ""