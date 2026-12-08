// tools/dbg/page-probes.cjs — the page scripts the debug bot (bot.cjs) runs
// in a game tab. Taken from the browser gates (test-b0/test-world.py: ST,
// WALK, PANEL, WIN): reading the page's debug handle window.__PAC_APP and
// steering the hero with the turn taps, as a player would.
"use strict";

// the tab's state: world, my seat and hero, the siege's codes, the net
const ST = `() => { const a = window.__PAC_APP, w = a && a.world(); if (!a) return null;
  const s = a.siege(), n = a.net(), me = a.seat();
  const h = w && me >= 0 ? w.heroes[me] : null;
  return { lobby: a.lobby.isOpen(), cur: s.cur, home: s.home, mine: s.mine,
    tick: w && w.tick, state: w && w.state, mode: w && w.mode, cols: w && w.COLS, seat: me, owner: w && w.ownerSeat,
    hero: h ? { x: h.x / w.SCALE, y: h.y / w.SCALE, h: h.h, alive: h.alive, score: h.score | 0 } : null,
    parked: w && w.layerState.portals ? Object.assign({}, w.layerState.portals.parked) : null,
    opened: !!(a.loop() && a.loop().opened()),
    net: n ? { dead: n.dead, seat: n.seat, owned: n.owned, refused: n.refused, watch: n.watch, msg: n.msg } : null }; }`;

// the portal's choice panel, when it shows
const PANEL = `() => { const p = document.getElementById('portal');
  if (!p || p.hidden) return null;
  return { text: p.innerText, buttons: [...p.querySelectorAll('[data-x]')].filter(b => !b.hidden)
           .map(b => [b.dataset.x, b.disabled]) }; }`;

// the event log's last lines
const LOG = `(n) => [...document.querySelectorAll('#eventLog li, #eventLog > *')].slice(-n).map(e => e.innerText)`;

// a conquest win injected into this tab's world (the gates' way): every dot
// eaten, every tower taken; one turn moves the sim on. My seat is the
// finisher (the portals layer's): else the relay gives the win to the
// room's creator — on a cold square, the square's placed player
const WIN = `() => { const w = window.world, me = window.__PAC_APP.seat(); w.dots.clear();
  for (const t of w.layerState.towers.list){ w.energ.delete(t.key); t.taken = true; }
  if (w.layerState.portals && me >= 0) w.layerState.portals.finisher = me;
  window.__PAC_APP.loop().tap(1); return true; }`;

// walk my hero along shortest routes to a goal: "cell:x,y", "ghost" or
// "dot"; safe keeps off energizers and towers. STOP ends it.
const WALK = `([goalKind, safe]) => { const D = [[0,-1],[1,0],[0,1],[-1,0]];
  window.__WALK_STOP = false;
  const W = { t: -1e9, s: 0, want: -1 };
  const tap = (l, w, h, sd) => { l.tap(sd); W.s = sd; W.t = w.simMs; W.want = h.want; };
  const step = () => { const a = window.__PAC_APP, l = a.loop(), w = l && l.world();
    if (window.__WALK_STOP) return;
    if (!w || !l.opened()){ requestAnimationFrame(step); return; }
    const me = a.seat(), h = w.heroes[me];
    if (!h || !h.alive){ requestAnimationFrame(step); return; }
    const S = w.SCALE, C = w.COLS, R = w.ROWS, fx = h.x / S, fy = h.y / S;
    const atC = h.x % S === 0 && h.y % S === 0, hd = D[h.h];
    const sx = atC ? fx : hd[0] > 0 ? Math.ceil(fx) : hd[0] < 0 ? Math.floor(fx) : Math.round(fx);
    const sy = atC ? fy : hd[1] > 0 ? Math.ceil(fy) : hd[1] < 0 ? Math.floor(fy) : Math.round(fy);
    const kxy = k => [(k / 1000) | 0, k % 1000];
    let goals;
    if (goalKind === "ghost") goals = w.ghosts.filter(g => !g.eaten).map(g => [Math.round(g.x / S), Math.round(g.y / S)]);
    else if (goalKind === "dot") goals = [...w.dots].map(kxy);
    else goals = [goalKind.slice(5).split(",").map(Number)];
    if (goalKind === "dot" && atC && !h.moving) goals = goals.filter(([x, y]) => !(x === sx && y === sy));
    const gset = new Set(goals.map(([x, y]) => y * C + x));
    const avoid = new Set();
    if (safe){
      for (const k of w.energ){ const [x, y] = kxy(k); avoid.add(y * C + x); }
      const tw = w.layerState.towers;
      if (tw) for (const t of tw.list){ const [x, y] = kxy(t.key); avoid.add(y * C + x); } }
    const open = (x, y) => x >= 0 && y >= 0 && x < C && y < R && (w.cell(x, y) || gset.has(y * C + x));
    const ok = (x, y) => open(x, y) && (!avoid.has(y * C + x) || gset.has(y * C + x));
    const field = (block) => { const dist = new Int32Array(C * R).fill(-1), q = [];
      if (block && goalKind !== "ghost") for (const g of w.ghosts){ if (g.eaten) continue;
        for (const ox of [Math.floor(g.x / S), Math.ceil(g.x / S)]) for (const oy of [Math.floor(g.y / S), Math.ceil(g.y / S)])
          if (ok(ox, oy) && !(ox === sx && oy === sy) && !gset.has(oy * C + ox)) dist[oy * C + ox] = -2; }
      for (const [x, y] of goals) if (ok(x, y)){ dist[y * C + x] = 0; q.push(x, y); }
      for (let i = 0; i < q.length; i += 2) for (let d = 0; d < 4; d++){
        const nx = q[i] + D[d][0], ny = q[i + 1] + D[d][1];
        if (!ok(nx, ny) || dist[ny * C + nx] !== -1) continue;
        dist[ny * C + nx] = dist[q[i + 1] * C + q[i]] + 1; q.push(nx, ny); }
      return dist; };
    let dist = field(true);
    if (dist[sy * C + sx] < 0) dist = field(false);
    const at = (x, y) => ok(x, y) ? dist[y * C + x] : -1;
    const d0 = at(sx, sy);
    if (d0 > 0){
      const back = (h.h + 2) % 4, gap = w.simMs - W.t;
      const busy = W.want === h.want && gap < 1000;
      const best = (x, y, d) => { const v = at(x + D[d][0], y + D[d][1]); return v >= 0 && v === at(x, y) - 1; };
      const armed = (t) => { let x = sx, y = sy;
        for (let n = 0; n < 400; n++){
          if (open(x + D[t][0], y + D[t][1])) return best(x, y, t);
          if (!best(x, y, h.h)) return false;
          x += hd[0]; y += hd[1]; }
        return false; };
      let want = -1;
      if (atC && !h.moving){ for (let d = 0; d < 4 && want < 0; d++) if (best(sx, sy, d)) want = d; }
      else {
        for (const t of [(h.h + 1) % 4, (h.h + 3) % 4]) if (want < 0 && armed(t)) want = t;
        if (want < 0 && best(sx, sy, h.h)) want = h.h;
        if (want < 0 && !atC) want = back;
      }
      const rel = want < 0 ? 0 : (want - h.want + 4) % 4;
      if (atC && !h.moving && want >= 0 && rel === 0 && gap >= 450){ tap(l, w, h, 1); requestAnimationFrame(step); return; }
      if (rel && !busy){
        if (want === back){ if (gap >= 450){ l.tap(1); tap(l, w, h, 1); } }
        else { const sd = rel === 3 ? -1 : 1;
          if (sd !== W.s || gap >= 450) tap(l, w, h, sd); } } }
    requestAnimationFrame(step); };
  requestAnimationFrame(step); return true; }`;
const STOP = `() => { window.__WALK_STOP = true; return true; }`;

// the page's player ticket {id, key, tab} — only written to a who-file
const TICKET = `() => { const me = JSON.parse(sessionStorage.getItem('pac.me') || 'null');
  const ids = JSON.parse(localStorage.getItem('pac.ids') || '{}');
  return me && me.id ? { id: me.id, key: (ids[me.id] || {}).key, tab: me.tab } : null; }`;

// a saved ticket put back into a new tab before the page runs (the page's
// IdBook: localStorage pac.ids {[id]: {key, kind}}, sessionStorage pac.me),
// so the same player comes back after the bot restarts; only the first
// load (a reload keeps what the page wrote since)
const SEAT_TICKET = (who) => "if (!sessionStorage.getItem('pac.me')) {" +
  "const w = " + JSON.stringify(who) + ";" +
  "const ids = JSON.parse(localStorage.getItem('pac.ids') || '{}');" +
  "ids[w.id] = { key: w.key, kind: 'guest' };" +
  "localStorage.setItem('pac.ids', JSON.stringify(ids));" +
  "sessionStorage.setItem('pac.me', JSON.stringify({ id: w.id, tab: w.tab, guest: w.id })); }";

// the tab as a visible one (a headless tab is "hidden": the loop would pause)
const VISIBLE = "Object.defineProperty(document,'hidden',{get:()=>false,configurable:true});" +
  "Object.defineProperty(document,'visibilityState',{get:()=>'visible',configurable:true});";

module.exports = { ST, PANEL, LOG, WIN, WALK, STOP, TICKET, SEAT_TICKET, VISIBLE };
