// report.mjs — judged measures + the texts -> the lines to print. Pure.
const ORDER = ["broken", "doubt", "noTarget", "ok"];      // the worst first
const fill = (text, args) => text.replace(/\{(\w+)\}/g, (_, k) => args[k]);
const number = (v) => v.toLocaleString("bg-BG", { maximumFractionDigits: 1, useGrouping: false });

function rangeText([a, b], texts) {
  if (a === null) return fill(texts.to, { b: number(b) });
  return b === null ? fill(texts.from, { a: number(a) }) : fill(texts.both, { a: number(a), b: number(b) });
}
function targetText(target, texts) {
  if (!target) return "";
  const range = fill(texts.target, { range: rangeText(target.ok, texts) });
  return " (" + range + (target.example ? ", " + texts.example : "") + ")";
}
const lineOf = (r, texts) => "  " + texts.verdicts[r.verdict].toLowerCase() + " — "
  + fill(texts.measures[r.id], { of: texts.maps[r.of] ?? r.of, value: number(r.value) }) + targetText(r.target, texts);

export function report(judged, texts) {
  const groups = ORDER.map((v) => judged.filter((r) => r.verdict === v)).filter((g) => g.length > 0);
  const totals = groups.map((g) => fill(texts.total, { n: g.length, verdict: texts.verdicts[g[0].verdict] }));
  return [texts.title + ": " + totals.join(", "), ...groups.flatMap((g) => ["", ...g.map((r) => lineOf(r, texts))])];
}
