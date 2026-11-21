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
// stats: {def, held} — each {key, args} — the owner's stat lines.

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
// (to.def, to.held) -> each its line's lang key; an answer without them (an
// older relay) keeps the old owner line and shows no stat lines
const STATS = { def: "portal.stats.def", held: "portal.stats.held" };
const hasStats = (to) => Object.keys(STATS).every((k) => Number.isFinite(to[k]));
const statsOf = (to) => Object.fromEntries(Object.entries(STATS).map(([k, key]) => [k, { key, args: { n: to[k] } }]));
// the owner line's key for another's maze: "Owner: {name}" with its stats
const OWNER_KEY = { true: "portal.stats.owner", false: "portal.whose" };
// the owner line of a square beyond, by whose it is
const LABEL = {
  foreign: (to) => ({ key: OWNER_KEY[hasStats(to)], args: { name: to.label } }),
  mine:    () => ({ key: "portal.mine" }),
  empty:   () => ({ key: "portal.empty" }),
};
const labelOf = (to) => (own.call(LABEL, to.whose) ? LABEL[to.whose] : LABEL.empty)(to);
// the stat lines part of a panel ({stats: {def, held}}), or none
const STATS_PART = { true: (to) => ({ stats: statsOf(to) }), false: () => ({}) };
// the choice for another player's maze (R6): ATTACK / TRANSIT / BACK
const choiceOf = (to) => ({ label: labelOf(to), ...STATS_PART[hasStats(to)](to),
                            buttons: ["attack", "transit", "cancel"] });
// the pay panel: the fee, my balance; PAY only with enough points
function payOf(to){
  const fee = to.fee, you = to.you;
  return { fee, you, canPay: Number.isFinite(fee) && Number.isFinite(you) && you >= fee,
           label: { key: "portal.fee", args: { fee, you } }, buttons: ["pay", "cancel"] };
}
// a refusal after a transfer (shown at home): its key and BACK to close it
const noticeOf = (key) => ({ label: { key }, buttons: ["cancel"] });
// the owner's notice (R14): who passes through which maze, GHOSTS ATTACK
const noteOf = (m) => ({ code: m.code, seat: m.seat, label: { key: "transit.note", args: { name: m.label } },
                         buttons: ["unleash"] });

// the via of a join through the portal on `side` of square `from` (the
// entrant comes in by the opposite side; a transit confirms its fee)
const FEE_OF = { transit: (to) => ({ fee: to.fee }) };
const viaOf = (world, from, side, to, how) =>
  ({ from, side: world.opposite[side], how, ...(own.call(FEE_OF, how) ? FEE_OF[how](to) : {}) });

export { portalModel, labelOf, choiceOf, payOf, noticeOf, noteOf, viaOf };
