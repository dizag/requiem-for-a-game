// src/adapters/net-relay/catchup-rowfeed.js — createRowFeed, the joiner's
// live input rows (I/F/V/BACK) and scene events without a world.
import { kindOf, unpackRules } from "./catchup-rules.js";

// ---------- B0 T12 additions (not in net-catchup.js) ----------
// createRowFeed(opts) — the joiner's live input rows WITHOUT a world: the
// I/F/V/BACK bookkeeping that createWatcher above is built on (rows, out,
// outTo, reviveAt, retiring, the bundle's tl), but stepping is the
// caller's. The net adapter never touches the world (it only delivers
// ticks), so the watcher path delivers frame + stage events per tick and
// the app steps. opts = {N, start, out, tl}; start = the first tick to
// deliver (the bundle's C: [T0..C) is replayed by the app, see
// replayBundle). X is not here: commands are the adapter's (relay-net.js).
export function createRowFeed(opts) {
  const N = opts.N;
  const rows = new Map();                 // тик -> масив(N) с дупки
  const ru = unpackRules(opts.out);
  const out = ru.out, outTo = ru.outTo;
  const reviveAt = new Map(), retiring = new Map();
  // net §6.7: the kinds of the live V/BACK (retKind, revKind) and an
  // out inside an already open hole (mid: tick -> [[seat, kind]])
  const retKind = new Map(), revKind = new Map(), mid = new Map();
  const start = opts.start | 0;
  // opts.tail (createWatcher): per-seat code rows starting at `start`
  for (let s = 0; s < N; s++) {
    const row = (opts.tail || [])[s] || [];
    for (let i = 0; i < row.length; i++) {
      const t = start + i;
      let r = rows.get(t);
      if (!r) rows.set(t, (r = new Array(N)));
      r[s] = row[i] | 0;
    }
  }
  for (const [s, from] of out) if (from >= start) retiring.set(s, from);
  const stageAt = new Map();
  for (const e of (opts.tl || [])) {
    if (!e || e.length < 3) continue;
    let a = stageAt.get(e[1]);
    if (!a) stageAt.set(e[1], (a = []));
    a.push([e[0], kindOf(e[2])]);
  }
  const outAt = (s, T) => {
    const f = out.get(s);
    if (f === undefined) return false;
    const to = outTo.get(s);
    if (to !== undefined && T >= to) return false;
    return T >= f;
  };
  const st = { N: N, cursor: start, desync: null, rows: rows, out: out,
               outTo: outTo, reviveAt: reviveAt, retiring: retiring };
  st.rowReady = function (T) {
    for (let s = 0; s < N; s++) {
      if (outAt(s, T)) continue;          // свободна седалка = правило 0
      const r = rows.get(T);
      if (!r || r[s] === undefined) return false;
    }
    return true;
  };
  st.frameAt = function (T) {
    const f = new Array(N).fill(0);
    const r = rows.get(T);
    if (r) for (let s = 0; s < N; s++) if (r[s] !== undefined) f[s] = r[s];
    return f;
  };
  // the scene events of tick T as [[seat, kind]] (net protocol §6.1), in
  // createWatcher's order: the bundle's line first (net §6.7: the kind
  // as it is; an old 1/0 line still reads in/out), then live V/BACK with
  // their kinds where it is silent
  st.stageFor = function (T) {
    const ev = [];
    const es = stageAt.size ? stageAt.get(T) : null;
    if (es) for (const e of es) ev.push([e[0], e[1]]);
    const told = (s) => !!(es && es.some(e => e[0] === s));
    for (const [s, tk] of retiring) if (tk === T && !told(s)) ev.push([s, retKind.get(s) || "out"]);
    for (const e of (mid.get(T) || [])) if (!told(e[0])) ev.push([e[0], e[1]]);
    for (const [s, tk] of reviveAt) if (tk === T && !told(s)) ev.push([s, revKind.get(s) || "in"]);
    return ev;
  };
  st.consume = function (T) { rows.delete(T); stageAt.delete(T); mid.delete(T); st.cursor = T + 1; };
  st.feed = function (m) {
    if (st.desync || !m) return;
    if (m.t === "I" || m.t === "F") {
      const src = m.src;
      if (src === undefined || src >= N) return;
      const seq = m.t === "I" ? (m.codes || []) : [m.code];
      for (let i = 0; i < seq.length; i++) {
        const t = (m.tick | 0) + i;
        if (t < st.cursor) continue;
        let r = rows.get(t);
        if (!r) rows.set(t, (r = new Array(N)));
        r[src] = seq[i] | 0;
      }
    } else if (m.t === "V") {
      const s = m.seat, from = m.from | 0;
      if (s === undefined || s >= N) return;
      const existing = out.get(s);
      // net §6.7: an out inside the open hole (away -> out at AWAY_MS)
      // is a scene event only; the hole and its zeros stay
      if (m.kind === "out" && existing !== undefined && !outTo.has(s)) {
        if (from < st.cursor) {
          st.desync = "vacant:late out седалка " + s + " @тик " + from +
                      " (cursor " + st.cursor + ")";
          return;
        }
        let a = mid.get(from);
        if (!a) mid.set(from, (a = []));
        a.push([s, "out"]);
        return;
      }
      if (from < st.cursor && !(existing !== undefined && existing <= from)) {
        st.desync = "vacant:late седалка " + s + " @тик " + from +
                    " (cursor " + st.cursor + ")";
        return;
      }
      if (m.codes && m.codes.length) {
        const s0 = from - m.codes.length;
        for (let i = 0; i < m.codes.length; i++) {
          const t = s0 + i;
          if (t < st.cursor) continue;
          let r = rows.get(t);
          if (!r) rows.set(t, (r = new Array(N)));
          r[s] = m.codes[i] | 0;
        }
      }
      if (existing === undefined) {
        out.set(s, from);
        retiring.set(s, from);
        retKind.set(s, m.kind || "out");
      } else if (outTo.has(s)) {
        outTo.delete(s);
        reviveAt.delete(s);
        out.set(s, from);
        retiring.set(s, from);
        retKind.set(s, m.kind || "out");
      }
    } else if (m.t === "BACK") {
      const b = m.from | 0;
      if (out.has(m.seat)) {
        if (b > st.cursor) {
          outTo.set(m.seat, b);
          reviveAt.set(m.seat, b);
          revKind.set(m.seat, m.kind || "in");
        } else {
          st.desync = "закъснял BACK @тик" + st.cursor;
        }
      }
    }
  };
  return st;
}
