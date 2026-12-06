// src/app/portal/model.js — world-map Task 10: what a portal offers my seat,
// as plain data. Pure: no DOM, no socket, no time.
//
// portalModel(view, square, world) -> {at, offer}
//   view:   {seat, parked, answer} — my seat, the portals layer's parked
//           map {seat: side}, and the relay's beyond answer once it came
//           ({code, side, to}: asked in square `code` for `side`);
//   square: {code} — the square of the room I play in;
//   world:  src/config/world.json (its sides).
//   at    = the side my seat is parked at, or null;
//   offer = {side, to} when the answer is for that side of this square
//           (to: null = a closed portal), else null.
// The panels (choiceOf, payOf, noticeOf, noteOf) carry lang keys, never
// text: {label: {key, args?}, buttons: [id...]} (a button id names its
// key in the view's table). Economy Task 13: the choice may carry
// stats: {fee, def, held} — each {key, args} — the owner's stat lines;
// maze tempo Task 9: and tempo, the maze's speed percent when it is not 100.
import { TEMPO_PCT } from "../../config/tempo.js";

const own = Object.prototype.hasOwnProperty;

function portalModel(view, square, world){
  const side = view && view.parked && view.seat >= 0 && own.call(view.parked, view.seat)
    ? view.parked[view.seat] : null;
  const at = side !== null && own.call(world.sides, side) ? side : null;
  const a = view && view.answer;
  const offer = at !== null && a && a.side === at && a.code === square.code ? { side: at, to: a.to } : null;
  return { at, offer };
}

// economy Task 13: the owner's stats a relay may send for another's maze
// (to.def, to.held) and the fee beside them (fix 1: the choice is made
// knowing both) -> each stat line's lang key and args; an answer without
// def/held (an older relay) keeps the old owner line and shows no stat lines
const STATS = {
  fee:  (to) => ({ key: "portal.stats.fee", args: { fee: to.fee } }),
  def:  (to) => ({ key: "portal.stats.def", args: { n: to.def } }),
  held: (to) => ({ key: "portal.stats.held", args: { n: to.held } }),
};
const hasStats = (to) => Number.isFinite(to.def) && Number.isFinite(to.held);
// maze tempo Task 9: the maze's tempo, a line only off the normal speed
const offTempo = (to) => Number.isInteger(to.tempo) && to.tempo !== TEMPO_PCT;
const TEMPO_STAT = { tempo: (to) => ({ key: "portal.stats.tempo", args: { pct: to.tempo } }) };
const NO_LINES = {};
// by "the answer has it": the lines' table
const OWNER_LINES = { true: STATS, false: NO_LINES };
const TEMPO_LINES = { true: TEMPO_STAT, false: NO_LINES };
const linesOf = (to) => ({ ...OWNER_LINES[hasStats(to)], ...TEMPO_LINES[offTempo(to)] });
const statsOf = (to) => Object.fromEntries(Object.entries(linesOf(to)).map(([k, line]) => [k, line(to)]));
// the owner line of a square beyond, by whose it is ("Owner: {name}" with its stats)
const LABEL = {
  foreign: (to) => ({ key: hasStats(to) ? "portal.stats.owner" : "portal.whose", args: { name: to.label } }),
  mine:    () => ({ key: "portal.mine" }),
  empty:   () => ({ key: "portal.empty" }),
};
const labelOf = (to) => (own.call(LABEL, to.whose) ? LABEL[to.whose] : LABEL.empty)(to);
// the stat lines part of a panel ({stats: {fee, def, held, tempo}}), or none
const statsPart = (to) => (hasStats(to) || offTempo(to) ? { stats: statsOf(to) } : {});
// the choice for another player's maze (R6): ATTACK / TRANSIT / BACK
const choiceOf = (to) => ({ label: labelOf(to), ...statsPart(to),
                            buttons: ["attack", "transit", "cancel"] });
// the pay panel: the fee, my balance; PAY only with enough points
function payOf(to){
  const fee = to.fee, you = to.you;
  return { fee, you, canPay: Number.isFinite(fee) && Number.isFinite(you) && you >= fee,
           label: { key: "portal.fee", args: { fee, you } }, buttons: ["pay", "cancel"] };
}
// a refusal after a transfer (shown at home): its key and BACK to close it
const noticeOf = (key, args) => ({ label: args ? { key, args } : { key }, buttons: ["cancel"] });
// the owner's notice (R14): who passes through which maze, GHOSTS ATTACK
const noteOf = (m) => ({ code: m.code, seat: m.seat, label: { key: "transit.note", args: { name: m.label } },
                         buttons: ["unleash"] });

// the via of a join through the portal on `side` of square `from` (the
// entrant comes in by the opposite side; a transit confirms its fee)
const FEE_OF = { transit: (to) => ({ fee: to.fee }) };
const viaOf = (world, from, side, to, how) =>
  ({ from, side: world.opposite[side], how, ...(own.call(FEE_OF, how) ? FEE_OF[how](to) : {}) });

export { portalModel, labelOf, choiceOf, payOf, noticeOf, noteOf, viaOf };
