# test-b0/panel_steps.py — the command panel's steps, shared by the browser
# gates (test-b0-owned.py, test-ghost-types.py, test-siege.py with
# siege_s1_s4.py). The panel (owner 2026-12-08/09, always open on a maze I
# own): the ghost buttons (a group, every living ghost picked on open), ALL,
# three kinds POSITION (the default) / PATROL / AMBUSH, the bait row, CLEAR,
# a live plan of the whole maze (canvas.cmdp-plan, dataset.cell = one cell
# in CSS px). There is no APPLY: a tap on the plan sends the kind's order to
# every living ghost of the group (src/adapters/hud-dom/command-orders.js).
# The panel's dataset: sel (the group, "0,2"), type (the kind).
# The gates import it after `sys.path.insert(0, <test-b0>)` (pw.py runs a
# gate with -I, so the gate's own folder is not on the path by itself).
import json, os, time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
with open(os.path.join(HERE, "src", "config", "config.json")) as f:
    _CMD = json.load(f)["commands"]
RANGE_DEF = _CMD["range"]["default"]      # the detect range every panel order uses

# the panel's dataset and what its kind buttons show ([type, text, lit, disabled])
PANEL = """() => { const p = document.getElementById('cmdPanel'); if (!p) return null;
  return Object.assign({}, p.dataset, {
    types: [...p.querySelectorAll('button[data-type]')].map(b => [b.dataset.type, b.textContent,
             b.classList.contains('on') ? 'on' : '', b.disabled ? 'off' : '']),
    ghosts: [...p.querySelectorAll('button[data-ghost]')].filter(b => !b.hidden).map(b => b.dataset.ghost),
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


def panel_open(page, secs=3):
    """the panel is shown and filled from an owned View (its sel is set)"""
    return bool(wait(lambda: page.is_visible("#cmdPanel") and "sel" in panel(page), secs))


def solo(page, g):
    """the group = ghost g alone (its button and the others' toggle);
    True once the panel's sel says so"""
    want = str(g)
    if not wait(lambda: "sel" in panel(page) and want in panel(page)["ghosts"], 3): return False
    for i in panel(page)["ghosts"]:
        inside = i in panel(page)["sel"].split(",")
        if inside != (i == want):
            page.click("#cmdPanel button[data-ghost='%s']" % i)
    return bool(wait(lambda: panel(page)["sel"] == want, 3))


def tap_cell(page, x, y):
    """a real mouse click on cell (x, y) of the panel's plan; the page's
    scroll is put back after it (the gates read the maze where it was)"""
    b = wait(lambda: page.evaluate(PLAN), 3)
    if not b: return False
    page.mouse.click(b[0] + (x + 0.5) * b[2], b[1] + (y + 0.5) * b[2])
    page.evaluate("([x, y]) => window.scrollTo(x, y)", b[3])
    return True


def patrol_ghost(page):
    """the real panel: the first live ghost alone, PATROL, one tap on the
    plan at the nearest reachable cell to the ghost (the centre). Returns
    (the ghost index, the centre [x, y]); (-1, None) when there is no live
    ghost or the panel will not pick it. The order is PATROL aggressive,
    range RANGE_DEF (command-orders.js TAP.patrol)."""
    g = page.evaluate(GHOST)
    if not g or not solo(page, g[0]): return -1, None
    page.click("#cmdPanel button[data-type='patrol']")
    if not wait(lambda: panel(page)["type"] == "patrol", 3): return -1, None
    c = open_cells(page, g[1], g[2], 1)
    if not c: return -1, None
    tap_cell(page, c[0][0], c[0][1])
    return g[0], list(c[0])


def is_patrol(t, center):
    """t is the panel's PATROL order around center: aggressive, RANGE_DEF"""
    return bool(t) and t.get("kind") == "ghost.patrol" and t.get("center") == center \
        and t.get("onDetect") == "aggressive" and t.get("range") == RANGE_DEF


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
