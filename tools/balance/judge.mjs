// judge.mjs — a measure against the owner's target -> its verdict. Pure.
// A target is {id, ok: [from, to], limit: [from, to], example?}; null = open.
const inside = ([from, to], v) => (from === null || v >= from) && (to === null || v <= to);

// the first zone that holds the value names the verdict
const ZONES = [["ok", (t) => t.ok], ["doubt", (t) => t.limit]];
const OUTSIDE = "broken";
const NO_TARGET = "noTarget";

function verdictOf(target, value) {
  if (!target) return NO_TARGET;
  return ZONES.find(([, zone]) => inside(zone(target), value))?.[0] ?? OUTSIDE;
}

export function judgeAll(measures, targets) {
  return measures.map((m) => {
    if (!Number.isFinite(m.value)) throw new Error("balance: " + m.id + " is not a number: " + m.value);
    const target = targets.find((t) => t.id === m.id);
    return { ...m, target, verdict: verdictOf(target, m.value) };
  });
}

const isBound = (b) => b === null || Number.isFinite(b);
const isRange = (r) => Array.isArray(r) && r.length === 2 && r.every(isBound)
  && (r[0] === null || r[1] === null || r[0] <= r[1]);
const holds = (out, inn) => (out[0] === null || (inn[0] !== null && inn[0] >= out[0]))
  && (out[1] === null || (inn[1] !== null && inn[1] <= out[1]));

const CHECKS = [
  ["no such measure", (t, ids) => ids.includes(t.id)],
  ["ok and limit must be [from, to]", (t) => isRange(t.ok) && isRange(t.limit)],
  ["ok must lie inside limit", (t) => holds(t.limit, t.ok)],
];

// throws on the first bad row: a target with a typo must not vanish quietly
export function checkTargets(targets, ids) {
  const seen = new Set();
  for (const t of targets) {
    const bad = CHECKS.find(([, good]) => !good(t, ids));
    if (bad) throw new Error("targets: " + t.id + ": " + bad[0]);
    if (seen.has(t.id)) throw new Error("targets: " + t.id + ": twice");
    seen.add(t.id);
  }
}
