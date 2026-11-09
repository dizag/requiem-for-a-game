#!/bin/bash
# A/B against the pre-fix core. Decides whether test-resume / test-loopback failures
# are a regression from the centre-only turn fix, or pre-existing.
cd /Users/dizag/projects/pacman-scroll-maze || exit 1

echo "=== как HTML-ът взима core (inline или src):"
grep -o 'src="[^"]*pacman-core[^"]*"' pacman-scroll-maze.html | head -3
grep -c "resumeCheck" pacman-scroll-maze.html

echo "=== дали net-lockstep сам си дърпа core:"
grep -n "require(.*pacman-core" net-lockstep.js | head -3

# A/B copies: same test file, core swapped for the pre-fix one.
sed 's|./pacman-core.js|./_core_old.js|g' test-resume.js > tmp-resume-old.js
sed 's|./pacman-core.js|./_core_old.js|g' test-loopback.js > tmp-loopback-old.js

for t in test-resume.js tmp-resume-old.js test-loopback.js tmp-loopback-old.js; do
  echo "--- $t"
  PAC_LOBBY=800 timeout 400 node "$t" > "_ab_${t}.log" 2>&1
  echo "exit=$? | $(grep -c FAIL "_ab_${t}.log") FAIL lines | tail:"
  tail -2 "_ab_${t}.log"
done