// end-push.cjs — Market part 2 final review fix 3: when a mission ends, the
// market pages that show it get a fresh state. Registered on book.onEnd after
// CourierSettle and MissionSale, so a poster's refund is already in it.
//   a record that waited at a market (where "market")  -> that market
//   a courier's poster standing at a market (stays)     -> the poster's market
// Each market is pushed once (desk.pushAt: every cid standing there).
"use strict";

// the market codes an ended record e touches
const codesOf = (e, stays) => [e.where === "market" ? e.code : null, e.poster ? stays.codeOf(e.poster) : null];

function pushOnEnd({ book, desk, stays }) {
  book.onEnd((e) => {
    for (const code of new Set(codesOf(e, stays).filter(Boolean))) desk.pushAt(code);
  });
}

module.exports = { pushOnEnd };
