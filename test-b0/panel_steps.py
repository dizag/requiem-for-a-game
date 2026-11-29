# test-b0/panel_steps.py — the COMMAND panel's steps, shared by the browser
# gates (test-b0-owned.py, test-ghost-types.py, test-siege.py with siege_s1_s4.py). The panel
# (spec 2026-11-29-command-panel-design): ghost buttons, the four types,
# onDetect + the modifiers, a live plan of the whole maze (canvas.cmdp-plan,
# dataset.cell = one cell in CSS px). There is no APPLY: each press and each
# tap on the plan sends at once.
# The gates import it after `sys.path.insert(0, <test-b0>)` (pw.py runs a
# gate with -I, so the gate's own folder is not on the path by itself).
import json, os, time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(HERE, "src", "config", "config.json")) as f:
    _CMD = json.load(f)["commands"]
RANGE_DEF = _CMD["range"]["default"]      # the detect range every panel order uses
GUARD_HALF = _CMD["guard"]["half"]        # a GUARD area: the tapped cell +- this
ROUTE_MAX = _CMD["route"]["maxPoints"]    # a PATROL route keeps at most this many points

# the panel's dataset and what its buttons show (text, lit)
PANEL = """() => { const p = document.getElementById('cmdPanel'); if (!p) return null;
  const row = (sel, k) => [...p.querySelectorAll(sel)].map(b => [b.dataset[k], b.textContent,
                                                                  b.classList.contains('on') ? 'on' : '']);
  return Object.assign({}, p.dataset, { types: row('button[data-type]', 'type'),
    detects: row('button[data-detect]', 'detect'), mods: row('button[data-mod]', 'mod'),
    hint: p.querySelector('.cmdp-h').textContent }); }"""

# the plan's box after it is scrolled into view: [left, top, cell, the
# page's scroll before], or null
PLAN = """() => { const c = document.querySelector('#cmdPanel canvas.cmdp-plan');
  if (!c || !c.dataset.cell) return null;
  const was = [window.scrollX, window.scrollY];
  c.scrollIntoView({ block: 'center' });
  const r = c.getBoundingClientRect(); return [r.left, r.top, +c.dataset.cell, was]; }"""

# the first ghost that is not eaten and its cell: [i, x, y], or null
GHOST = """() => { const w = window.__PAC_APP.world(), S = w.SCALE;
  for (let i = 0; i < w.ghosts.length; i++){ const g = w.ghosts[i];
    if (!g.eaten) return [i, Math.round(g.x / S), Math.round(g.y / S)]; }
  return null; }"""


def wait(fn, secs, step=0.1):
    t0 = time.time()
    while time.time() - t0 < secs:
        try:
            v = fn()
            if v: return v
        except Exception:
            pass
        time.sleep(step)
    return None


def panel(page):
    return page.evaluate(PANEL)


def pick(page, g):
    """click ghost g's button in the panel; True once the panel has it"""
    page.click("#cmdPanel button[data-ghost='%d']" % g)
    return bool(wait(lambda: panel(page)["ghost"] == str(g), 3))


def tap_cell(page, x, y):
    """a real mouse click on cell (x, y) of the panel's plan; the page's
    scroll is put back after it (the gates read the maze where it was)"""
    b = wait(lambda: page.evaluate(PLAN), 3)
    if not b: return False
    page.mouse.click(b[0] + (x + 0.5) * b[2], b[1] + (y + 0.5) * b[2])
    page.evaluate("([x, y]) => window.scrollTo(x, y)", b[3])
    return True


def guard_area(page, x, y):
    """the GUARD area a tap on (x, y) gives: +-GUARD_HALF kept inside the maze"""
    cols, rows = page.evaluate("() => { const w = window.__PAC_APP.world(); return [w.COLS, w.ROWS]; }")
    return [max(0, x - GUARD_HALF), max(0, y - GUARD_HALF),
            min(cols - 1, x + GUARD_HALF), min(rows - 1, y + GUARD_HALF)]


def guard_ghost(page, onDetect):
    """the real panel: the first live ghost's button, GUARD, onDetect, one tap
    on the ghost's cell (the area's centre). Returns (the region the panel
    reports, the region expected, the ghost index); (None, None, -1) when
    the panel has no live ghost."""
    g = page.evaluate(GHOST)
    if not g or not pick(page, g[0]): return None, None, -1
    page.click("#cmdPanel button[data-type='guard']")
    page.click("#cmdPanel button[data-detect='%s']" % onDetect)
    tap_cell(page, g[1], g[2])
    want = ",".join(map(str, guard_area(page, g[1], g[2])))
    reg = wait(lambda: panel(page)["region"], 3)
    return reg, want, g[0]


def open_cells(page, fx, fy, n, ghost_far=0, hero_far=0):
    """n open cells reachable from (fx, fy), nearest first, consecutive ones
    at least 2 apart (Manhattan); more than ghost_far from every ghost and
    hero_far from every live hero. [[x, y], ...]"""
    return page.evaluate("""([fx, fy, n, gf, hf]) => { const w = window.__PAC_APP.world(), S = w.SCALE;
      const C = w.COLS, R = w.ROWS, D = [[0,-1],[1,0],[0,1],[-1,0]];
      const seen = new Set([fy * C + fx]), q = [[fx, fy]], out = [];
      const far = (x, y) => w.ghosts.every(g => Math.hypot(g.x / S - x, g.y / S - y) > gf) &&
        w.heroes.every(h => !h.alive || Math.hypot(h.x / S - x, h.y / S - y) > hf);
      for (let i = 0; i < q.length && out.length < n; i++){ const [x, y] = q[i];
        if (w.reach.has(y * C + x) && far(x, y) &&
            out.every(o => Math.abs(o[0] - x) + Math.abs(o[1] - y) >= 2)) out.push([x, y]);
        for (const [dx, dy] of D){ const nx = x + dx, ny = y + dy, k = ny * C + nx;
          if (nx < 0 || ny < 0 || nx >= C || ny >= R || seen.has(k) || !w.cell(nx, ny)) continue;
          seen.add(k); q.push([nx, ny]); } }
      return out; }""", [fx, fy, n, ghost_far, hero_far])
