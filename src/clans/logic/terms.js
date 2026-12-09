// terms.js — what a clan asks of a player who asks to join (owner
// 2026-12-09): an entry fee paid on approval into the vault, a
// recommendation from a member, a number of delivered packages. Each is off
// (0 / false) until the leader sets it. An invite asks none of them: the
// clan wanted that player.
export const noTerms = () => ({ fee: 0, vouch: false, deliveries: 0 });

const upTo = (max) => (v) => Number.isInteger(v) && v >= 0 && v <= max;

// a term the leader may set -> its check (null = fine)
export const TERM_CHECKS = {
  fee:        (v, cfg) => (upTo(cfg.clan.entryFeeMax)(v) ? null : "clan.badFee"),
  vouch:      (v) => (typeof v === "boolean" ? null : "clan.badVouch"),
  deliveries: (v, cfg) => (upTo(cfg.clan.deliveriesMax)(v) ? null : "clan.badDeliveries"),
};

// may this player ask to join? (null = yes, else the refusal {key, args})
export function askBlock(t, id, { balance, delivered }){
  const short = t.deliveries ? t.deliveries - delivered(id) : 0;
  if (short > 0) return { key: "clan.fewDeliveries", args: { n: short } };
  if (t.fee && balance(id) < t.fee) return { key: "clan.poorFee", args: { n: t.fee } };
  return null;
}

// may the clan let this ask in now? (null = yes, else the refusal key)
export function okBlock(t, a, { balance, cfg }){
  if (t.vouch && (a.vouches || []).length < cfg.clan.vouchesNeed) return "clan.needVouch";
  if (t.fee && balance(a.id) < t.fee) return "clan.theyPoor";
  return null;
}
