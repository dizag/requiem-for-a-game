// rights.js — who may do what in a clan (docs/wiki/design-clans.md, „Права“).
// One row per message: the roles that may send it. "none" = a player with no
// clan, "relay" = the game relay (the fee cut). Kicking also needs a rank
// above the one kicked (KICK_OVER).

export const RIGHTS = {
  clanCreate:   ["none"],
  clanAccept:   ["none"],
  clanApply:    ["none"],
  clanApplyOk:  ["leader", "officer"],
  clanApplyNo:  ["leader", "officer"],
  clanVouch:    ["leader", "officer", "member"],
  clanDecline:  ["none", "leader", "officer", "member"],
  clanInvite:   ["leader", "officer"],
  clanKick:     ["leader", "officer"],
  clanRole:     ["leader"],
  clanLead:     ["leader"],
  clanEdit:     ["leader"],
  clanDisband:  ["leader"],
  clanLeave:    ["leader", "officer", "member"],
  clanDeposit:  ["leader", "officer", "member"],
  clanWithdraw: ["leader", "officer"],
  clanAsk:      ["member"],
  clanAskOk:    ["leader", "officer"],
  clanAskNo:    ["leader", "officer"],
  clanStorePut:  ["leader", "officer", "member"],
  clanStoreTake: ["leader", "officer"],
  clanStoreAsk:  ["member"],
  clanStoreOk:   ["leader", "officer"],
  clanStoreNo:   ["leader", "officer"],
  clanSay:      ["leader", "officer", "member"],
  clanFee:      ["relay"],
  clanMove:     ["relay"],
};

// who each role may kick
export const KICK_OVER = {
  leader:  ["officer", "member"],
  officer: ["member"],
  member:  [],
};

export const ROLES = ["leader", "officer", "member"];

export const may = (role, t) => (RIGHTS[t] || []).includes(role);
export const mayKick = (role, target) => (KICK_OVER[role] || []).includes(target);
