// stats.cjs — small number helpers of the probes (pure functions)
"use strict";

// the q-quantile (0..1) of a list of numbers, nearest rank; null when empty
function quantile(xs, q) {
  if (!xs.length) return null;
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

const round = (x) => (x === null || x === undefined ? null : Math.round(x));

module.exports = { quantile, round };
