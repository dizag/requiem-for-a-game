// terms.js — what a clan asks of a player who asks to join (owner
// 2026-12-09): an entry fee paid on approval into the vault, a
// recommendation from a member, a number of delivered packages, and the
// clan trial (owner 2026-12-10): packages delivered to mazes of the clan's
// own members (only the current members count). Each is off
// (0 / false) until the leader sets it. An invite asks none of them: the
// clan wanted that player.
export const noTerms = () => ({ fee: 0, vouch: false, deliveries: 0, trial: 0 });

const upTo = (max) => (v) => Number.isInteger(v) && v >= 0 && v <= max;

// a term the leader may set -> its check (null = fine)
export const TERM_CHECKS = {
  fee:        (v, cfg) => (upTo(cfg.clan.entryFeeMax)(v) ? null : "clan.badFee"),
  vouch:      (v) => (typeof v === "boolean" ? null : "clan.badVouch"),
  deliveries: (v, cfg) => (upTo(cfg.clan.deliveriesMax)(v) ? null : "clan.badDeliveries"),
  trial:      (v, cfg) => (upTo(cfg.clan.trialMax)(v) ? null : "clan.badTrial"),
};

const NO_TRIAL = () => 0;
// packages `id` delivered to mazes of these members (ctx.deliveredTo; none = 0)
export const trialOf = (ctx, id, members) => (ctx.deliveredTo || NO_TRIAL)(id, members);

// may this player ask to join? (null = yes, else the refusal {key, args});
// members = the clan's member ids (whose mazes the trial counts)
export function askBlock(t, id, ctx, members = []){
  const { balance, delivered } = ctx;
  const short = t.deliveries ? t.deliveries - delivered(id) : 0;
  if (short > 0) return { key: "clan.fewDeliveries", args: { n: short } };
  const trial = t.trial ? t.trial - trialOf(ctx, id, members) : 0;
  if (trial > 0) return { key: "clan.fewTrial", args: { n: trial } };
  if (t.fee && balance(id) < t.fee) return { key: "clan.poorFee", args: { n: t.fee } };
  return null;
}

// may the clan let this ask in now? (null = yes, else the refusal key)
export function okBlock(t, a, { balance, cfg }){
  if (t.vouch && (a.vouches || []).length < cfg.clan.vouchesNeed) return "clan.needVouch";
  if (t.fee && balance(a.id) < t.fee) return "clan.theyPoor";
  return null;
}
