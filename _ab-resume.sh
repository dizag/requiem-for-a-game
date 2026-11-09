#!/bin/bash
# A/B: старият resumeCheck срещу фикснатия, за да се види дали стал-овете са предистория.
cd "$(dirname "$0")"
cp pacman-core.js _core_fixed.js
trap 'cp _core_fixed.js pacman-core.js; echo "RESTORED: $(md5 -q pacman-core.js)"' EXIT

python3 - <<'PY'
import re
src = open("pacman-core.js").read()
i = src.index("  function resumeCheck(h){")
j = src.index("\n  }\n", i) + len("\n  }\n")
old = """  function resumeCheck(h){
    const wa = h.want;
    const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);
    if (cellOpen(cx + DIRS[wa][0], cy + DIRS[wa][1])){
      rotateCamTo(h, wa); h.moving = true;
    } else if (cellOpen(cx + DIRS[h.h][0], cy + DIRS[h.h][1])) h.moving = true;
  }
"""
open("pacman-core.js", "w").write(src[:i] + old + src[j:])
print("вернат е СТАРИЯТ resumeCheck")
PY

echo "=== OLD core: test-loopback + test-resume"
timeout 600 node test-loopback.js > _tl-before.log 2>&1; echo "lb(before) exit=$?"; tail -2 _tl-before.log
timeout 900 node test-resume.js  > _trs-before.log 2>&1; echo "rs(before) exit=$?"; tail -2 _trs-before.log

cp _core_fixed.js pacman-core.js
trap - EXIT
echo "=== NEW core: същите два теста"
timeout 600 node test-loopback.js > _tl-after2.log 2>&1; echo "lb(after) exit=$?"; tail -2 _tl-after2.log
timeout 900 node test-resume.js  > _trs-after2.log 2>&1; echo "rs(after) exit=$?"; tail -2 _trs-after2.log
echo "=== РАЗЛИКА old vs new (броящи се линии):"
for f in loopback resume; do
  echo "--- $f:"
  grep -o "FAIL:[^|]*" _t[lr]-before.log 2>/dev/null | sort | uniq -c | head -3
  echo "  OLD край:" $(grep "ГАТЕЛ\|test-resume" _t[lr]-before.log | tail -2 | tr '\n' ' ')
  echo "  NEW край:" $(grep "ГАТЕЛ\|test-resume" _t[lr]-after2.log | tail -2 | tr '\n' ' ')
done