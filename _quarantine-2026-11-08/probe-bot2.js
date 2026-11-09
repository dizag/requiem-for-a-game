// probe-bot2.js — омнишънт бот v2 за пробите (не гейт). Промени спрямо
// test-win.js:
// - бяга от ВСИЧКИ близки духове, не само от най-близкия;
// - „очите" (g.eaten) не са заплаха;
// - клетка без BFS разстояние към дух = БЕЗОПАСНА (голяма стойност), не 0;
// - при power гони само НЕизяден дух на diff <= 4.
"use strict";
const { SCALE } = require('./pacman-core.js');
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = (x, y) => x + ',' + y;

function bfsField(w, sx, sy, maxDepth, stopOnDot, ban) {
  const dist = new Map();
  dist.set(key(sx, sy), 0);
  let frontier = [[sx, sy]];
  for (let d = 0; d < maxDepth && frontier.length; d++) {
    const next = [];
    for (const [x, y] of frontier) {
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy, k = key(nx, ny);
        if (dist.has(k) || !w.cell(nx, ny)) continue;
        dist.set(k, d + 1);
        if (stopOnDot && w.dots.has(nx * 1000 + ny) && !(ban && ban.has(k))) return { dist, dot: [nx, ny] };
        next.push([nx, ny]);
      }
    }
    frontier = next;
  }
  return { dist, dot: null };
}

function nextPoint(w, h) {
  const S = SCALE;
  if (h.x % S === 0 && h.y % S === 0) {
    const x = h.x / S, y = h.y / S;
    if (!w.cell(x, y)) return null;
    return { x, y, at: true };
  }
  const d = DIRS[h.h];
  let px, py;
  if (d[1] === -1) { py = Math.floor(h.y / S); px = Math.round(h.x / S); }
  else if (d[1] === 1) { py = Math.ceil(h.y / S); px = Math.round(h.x / S); }
  else if (d[0] === 1) { px = Math.ceil(h.x / S); py = Math.round(h.y / S); }
  else { px = Math.floor(h.x / S); py = Math.round(h.y / S); }
  if (!w.cell(px, py)) return null;
  return { x: px, y: py, at: false };
}

const bots2 = new WeakMap();

// threat = всички НЕизядени духове в радиус; gD = най-малката манхатънова
function threats(w, x, y, rad) {
  const out = [];
  let minD = 99;
  for (const gh of w.ghosts) {
    if (gh.eaten) continue;
    const d = Math.abs(gh.x / SCALE - x) + Math.abs(gh.y / SCALE - y);
    if (d < minD) minD = d;
    if (d <= rad) out.push(gh);
  }
  return { list: out, gD: minD };
}

// безопасно число на клетка = min BFS разстояние до всички заплашващи духове;
// липсваща стойност = духът не стига до там в дълбочината = безопасно
function safeVal(w, fields, nx, ny) {
  let s = 99;
  for (const f of fields) {
    const v = f.dist.get(key(nx, ny));
    const vv = v === undefined ? 40 : v;
    if (vv < s) s = vv;
  }
  return s;
}

function botCode2(w, i) {
  const h = w.heroes[i];
  if (!h.alive) return 0;
  let st = bots2.get(w); if (!st) { st = {}; bots2.set(w, st); }
  let bs = st[i]; if (!bs) { bs = st[i] = { target: null, ban: new Set(), idle: 0, dots0: w.dots.size }; };
  if (w.dots.size < bs.dots0) { bs.idle = 0; bs.dots0 = w.dots.size; } else bs.idle++;
  if (bs.idle > 500) { if (bs.target) bs.ban.add(key(bs.target[0], bs.target[1])); bs.target = null; bs.idle = 40;
    if (bs.ban.size > 60) bs.ban.clear(); }

  // ---- спрелият hero: събуди сега ----
  if (!h.moving) {
    const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);
    const th = threats(w, cx, cy, 99);
    const cands = [];
    for (let di = 0; di < 4; di++) {
      const [dx, dy] = DIRS[di];
      if (w.cell(cx + dx, cy + dy)) cands.push([di, cx + dx, cy + dy]);
    }
    if (!cands.length) return 0;
    let wantDi = null;
    const near = threats(w, cx, cy, 8);
    if (!h.pow && near.list.length) {
      const fields = near.list.map(g => bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 12, false));
      let best = -1;
      for (const [di, nx, ny] of cands) {
        const v = safeVal(w, fields, nx, ny);
        if (v > best) { best = v; wantDi = di; }
      }
    } else {
      bs.target = null;
      // събуждане: към най-близката точка, иначе най-далеч от духовете
      const df = bfsField(w, cx, cy, 30, true, bs.ban);
      if (df.dot) {
        bs.target = df.dot;
        const tf = bfsField(w, bs.target[0], bs.target[1], 30, false);
        let best = 1e9;
        for (const [di, nx, ny] of cands) {
          const v = tf.dist.get(key(nx, ny));
          if (v !== undefined && v < best) { best = v; wantDi = di; }
        }
      }
      if (wantDi === null) {
        const near5 = threats(w, cx, cy, 5);
        if (near5.list.length) {
          const fields = near5.list.map(g => bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 8, false));
          let best = -1;
          for (const [di, nx, ny] of cands) {
            const v = safeVal(w, fields, nx, ny);
            if (v > best) { best = v; wantDi = di; }
          }
        }
      }
    }
    if (wantDi === null) wantDi = cands[0][0];
    const diff = (wantDi - h.want + 4) % 4;
    if (diff === 1) return 2;
    if (diff === 3) return 1;
    if (diff === 2) return 3;
    return 0;
  }

  // ---- движещият се hero ----
  const P = nextPoint(w, h);
  if (!P) return 0;
  const cx = Math.round(h.x / SCALE), cy = Math.round(h.y / SCALE);

  const near = null; // (no-op запаметен израз премахнат — заплахи са tBoth)
  // опасните разстояния мерим от центъра И от следващата точка (като v1)
  const tBoth = (() => {
    let minD = 99; const list = new Map();
    for (const gh of w.ghosts) {
      if (gh.eaten) continue;
      const d = Math.min(
        Math.abs(gh.x / SCALE - cx) + Math.abs(gh.y / SCALE - cy),
        Math.abs(gh.x / SCALE - P.x) + Math.abs(gh.y / SCALE - P.y));
      if (d <= 6) list.set(gh, d);
      if (d < minD) minD = d;
    }
    return { list: [...list.keys()], gD: minD };
  })();

  const all = [];
  for (let di = 0; di < 4; di++) {
    const [dx, dy] = DIRS[di];
    if (w.cell(P.x + dx, P.y + dy)) all.push([di, P.x + dx, P.y + dy]);
  }
  if (!all.length) return 0;
  const noBack = all.filter(([di]) => P.at || di !== (h.h + 2) % 4);

  // опасност = който и да е дух на diff <= 5 от P (или от центъра); fleeing
  // гледа ВСИЧКИ тях
  const fleeing = !h.pow && tBoth.gD <= 5;
  const cands = fleeing ? all : (noBack.length ? noBack : all);

  let wantDi = null;
  if (h.pow && tBoth.gD <= 4) {
    // power: гони най-близкия НЕизяден дух на diff <= 4
    let gt = null, gtd = 99;
    for (const gh of w.ghosts) {
      if (gh.eaten) continue;
      const d = Math.min(
        Math.abs(gh.x / SCALE - cx) + Math.abs(gh.y / SCALE - cy),
        Math.abs(gh.x / SCALE - P.x) + Math.abs(gh.y / SCALE - P.y));
      if (d < gtd) { gtd = d; gt = gh; }
    }
    if (gt && gtd <= 4) {
      const gf = bfsField(w, Math.round(gt.x / SCALE), Math.round(gt.y / SCALE), 16, false);
      let best = 1e9;
      for (const [di, nx, ny] of cands) {
        const v = gf.dist.get(key(nx, ny));
        if (v !== undefined && v < best) { best = v; wantDi = di; }
      }
    }
  } else if (fleeing) {
    const fields = tBoth.list.map(g => bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 14, false));
    let best = -1;
    for (const [di, nx, ny] of cands) {
      const v = safeVal(w, fields, nx, ny);
      if (v > best) { best = v; wantDi = di; }
    }
    bs.target = null;
  } else {
    const tkey = bs.target ? bs.target[0] * 1000 + bs.target[1] : -1;
    if (!bs.target || !(w.dots.has(tkey) || w.energ.has(tkey))) {
      let eBest = null, eD = 11;
      for (const ek of w.energ) {
        const ex = (ek / 1000) | 0, ey = ek % 1000;
        const d = Math.abs(ex - P.x) + Math.abs(ey - P.y);
        if (d < eD) { eD = d; eBest = [ex, ey]; }
      }
      if (eBest) bs.target = eBest;
      else {
        const df = bfsField(w, P.x, P.y, 30, true, bs.ban);
        bs.target = df.dot || null;
      }
    }
    if (bs.target) {
      const tf = bfsField(w, bs.target[0], bs.target[1], 30, false);
      const nearCells = threats(w, P.x, P.y, 6);
      let best = 1e9;
      const fields = nearCells.list.map(g => bfsField(w, Math.round(g.x / SCALE), Math.round(g.y / SCALE), 8, false));
      for (const [di, nx, ny] of cands) {
        const v = tf.dist.get(key(nx, ny));
        if (v === undefined) continue;
        let pen = 0;
        if (fields.length) {
          const gd = safeVal(w, fields, nx, ny);
          if (gd < v) pen = 50;
        }
        const score = v + pen;
        if (score < best) { best = score; wantDi = di; }
      }
    }
    if (wantDi === null) wantDi = noBack.some(([di]) => di === h.h) ? h.h : (noBack[0] ? noBack[0][0] : all[0][0]);
  }
  if (wantDi === null) return 0;

  const diff = (wantDi - h.want + 4) % 4;
  if (diff === 0) return 0;
  // реверс (diff 2) само при опасност или капан (единственият изход е назад)
  if (diff === 2 && !fleeing && noBack.length > 1) {
    const alt = noBack.find(([di]) => di !== h.h);
    if (alt) { const d2 = (alt[0] - h.want + 4) % 4; return d2 === 1 ? 2 : d2 === 3 ? 1 : 0; }
    return 0;
  }
  if (diff === 1) return 2;
  if (diff === 3) return 1;
  return 3;
}

module.exports = { botCode2 };
