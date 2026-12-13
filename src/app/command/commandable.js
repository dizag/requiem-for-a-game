// src/app/command/commandable.js — owner 2026-12-13 (spec
// 2026-12-13-ghost-control-when-occupied-design): ghost control only where
// someone is. A maze is commandable when it is mine AND (my hero is in it OR
// its square has attackers > 0). Pure: the one place this rule lives; the
// COMMAND panel's target, auto-open and the world map's pick consume it.
//   code: the maze's room code; isMine(code); curCode: the maze I am in;
//   attackersOf(code) -> the attackers on its square now (0 with none)
const SOMEONE = [
  (code, at) => code === at.curCode,
  (code, at) => at.attackersOf(code) > 0,
];

export function commandable(code, at){
  if (typeof code !== "string" || code === "" || !at.isMine(code)) return false;
  return SOMEONE.some((there) => there(code, at));
}
