#!/bin/zsh
# _v9-work/racecount.sh — колко от червените probe-scope са vacant-replay,
# за СЕГАШНИЯ код и за снимката преди промените (multiplayer-hotjoin/).
# Смята се последователно на една машина, за да не си пречат двата клона.
N=${1:-15}
R=/tmp/racecount
mkdir -p $R
echo "--- сегашен код:"
for i in {1..$N}; do
  node /Users/dizag/projects/pacman-scroll-maze/_v9-work/probe-scope.js >$R/now-$i.txt 2>&1
  printf "%s " "$(grep -c 'DESYNC' $R/now-$i.txt | tr -d '\n')$(grep -o 'разминавания в tickHash (само тук светът Е различен): [0-9]*' $R/now-$i.txt | grep -o '[0-9]*$')"
done
echo ""
echo "--- снимка преди промените (multiplayer-hotjoin):"
for i in {1..$N}; do
  (cd $R && NODE_PATH=/Users/dizag/projects/pacman-scroll-maze/node_modules \
     node /tmp/baseline/_v9-work/probe-scope.js >$R/before-$i.txt 2>&1)
  printf "%s " "$(grep -c 'DESYNC' $R/before-$i.txt | tr -d '\n')$(grep -o 'разминавания в tickHash (само тук светът Е различен): [0-9]*' $R/before-$i.txt | grep -o '[0-9]*$')"
done
echo ""
echo "(формат: <брой DESYNC>-<брой hash-разлики> наrun; 00 = чист)"