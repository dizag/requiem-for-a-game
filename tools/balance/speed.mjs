// speed.mjs — how much faster the hero is than a chasing ghost, in percent.
// Pure: facts (facts.mjs) -> measures {id, of?, value}. A pace is ms per
// cell: smaller is faster.
const PCT = 100;
const paceAt = (p, dots) => Math.max(p.min, p.base - p.by * Math.floor(dots / p.every));
const lead = ({ hero, ghost }, dots) => (paceAt(ghost, dots) / paceAt(hero, dots) - 1) * PCT;
const tidy = (v) => Number(v.toFixed(6));     // 1.2 - 1 is not 0.2 in floats

export const speed = (facts) => [
  { id: "leadStart", value: tidy(lead(facts, 0)) },
  ...facts.maps.map((m) => ({ id: "leadEnd", of: m.name, value: tidy(lead(facts, m.dots)) })),
];
