// economy.mjs — the points: where they come from against what they buy.
// Pure: facts (facts.mjs) -> measures {id, of?, value}.
const PCT = 100;
const pct = (part, whole) => (part / whole) * PCT;

const perMap = (id, f) => (facts) =>
  facts.maps.map((m) => ({ id, of: m.name, value: f(facts, m.dots * facts.scoreDot) }));

const cheapest = (facts) => Math.min(...facts.wares.map((w) => w.price));
const middleMission = ({ mission: m }) => (m.perSquare * (m.distMin + m.distMax)) / 2;

const MEASURES = [
  perMap("mazeBuys", (facts, income) => income / cheapest(facts)),
  perMap("missionVsMaze", (facts, income) => pct(middleMission(facts), income)),
  perMap("feeVsMaze", (facts, income) => pct(facts.fee.base, income)),
  (facts) => [{ id: "feeEatsMission", value: pct(facts.fee.max, facts.mission.perSquare) }],
  (facts) => facts.wares.filter((w) => w.marketPrice !== null)
    .map((w) => ({ id: "shopVsMarket", of: w.name, value: w.price / w.marketPrice })),
  (facts) => [{ id: "swapGain", value: Math.max(...facts.swaps.map((s) => s.worth - s.paid)) }],
];

export const economy = (facts) => MEASURES.flatMap((measure) => measure(facts));
