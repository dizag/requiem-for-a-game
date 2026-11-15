// table.js — decision-table rules engine (spec: B0 Task 4).
// A row {id, when:{dim:value|"*"}, then:[[action, params]], prio=0} matches a
// ctx when every non-"*" dim equals ctx[dim]; a dim missing from `when` is
// "*". Winner: highest specificity (non-"*" dims), then highest prio, then
// earliest row. Two rows of equal specificity and prio that could both match
// one ctx are rejected at compile time, so the row-order tie never decides
// between rows that genuinely compete.
// Optional row field `guard` (B0 T8, ruling R2): the name of a predicate in
// the `guards` registry (actions.js createGuards). It is not a dim and does
// not count for specificity or the overlap check; lookup(ctx, w) skips a
// candidate whose guard returns false, so the next-best row wins. A guard
// name not in the registry (or any guard with no registry) throws here.
// lookup does not scan the table: rows are bucketed by event+a+b (each value
// or "*"), and a ctx checks only the up-to-8 buckets it can fall into.
import { fnv1a, canon } from "../hash.js";

const ANY = "*";
const KEY_DIMS = ["event", "a", "b"];

function val(when, d){
  const v = when[d];
  return v === undefined ? ANY : v;
}

function bucketKey(e, a, b){ return JSON.stringify([e, a, b]); }

function compileTable(rows, dims, guards){
  const known = new Set(dims);
  const ids = new Set();
  const info = rows.map((row, idx) => {
    if (ids.has(row.id)) throw new Error("rules: duplicate id " + row.id);
    ids.add(row.id);
    if (row.guard !== undefined && !(guards && guards.has(row.guard)))
      throw new Error("rules: unknown guard " + row.guard + " in " + row.id);
    const when = row.when || {};
    let spec = 0;
    for (const d of Object.keys(when)) {
      if (!known.has(d)) throw new Error("rules: unknown dim " + d + " in " + row.id);
      if (when[d] !== ANY) spec++;
    }
    return { row, idx, spec, prio: row.prio || 0, vals: dims.map(d => val(when, d)) };
  });

  // overlap: same specificity and prio, and every dim equal or "*" on one side
  const groups = new Map();
  for (const r of info) {
    const g = r.spec + "|" + r.prio;
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(r);
  }
  for (const g of groups.values())
    for (let i = 0; i < g.length; i++)
      for (let j = i + 1; j < g.length; j++) {
        const x = g[i].vals, y = g[j].vals;
        if (x.every((v, k) => v === ANY || y[k] === ANY || v === y[k]))
          throw new Error("rules overlap: " + g[i].row.id + " " + g[j].row.id);
      }

  const buckets = new Map();
  for (const r of info) {
    const k = bucketKey(...KEY_DIMS.map(d => val(r.row.when || {}, d)));
    if (!buckets.has(k)) buckets.set(k, []);
    buckets.get(k).push(r);
  }

  function matches(row, ctx){
    const when = row.when || {};
    for (const d of dims) {
      const v = when[d];
      if (v !== undefined && v !== ANY && v !== ctx[d]) return false;
    }
    return true;
  }

  // only evaluated for a candidate that would beat the current best; guards
  // are pure, so skipping the call for a losing row changes nothing
  function passes(row, ctx, w){
    return row.guard === undefined || guards.test(row.guard, w, ctx);
  }

  function lookup(ctx, w){
    let best = null;
    for (const e of [ctx.event, ANY])
      for (const a of [ctx.a, ANY])
        for (const b of [ctx.b, ANY]) {
          const bucket = buckets.get(bucketKey(e, a, b));
          if (!bucket) continue;
          for (const r of bucket) {
            if (!matches(r.row, ctx)) continue;
            if ((!best || r.spec > best.spec || (r.spec === best.spec &&
                (r.prio > best.prio || (r.prio === best.prio && r.idx < best.idx)))) &&
                passes(r.row, ctx, w))
              best = r;
          }
        }
    return best ? best.row : null;
  }

  const sorted = [...rows].sort((p, q) => (p.id < q.id ? -1 : p.id > q.id ? 1 : 0));
  const hash = fnv1a(canon(sorted.map(r => ({ ...r, prio: r.prio || 0 }))));

  return { lookup, hash, rows };
}

export { compileTable };
