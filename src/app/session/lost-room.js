// src/app/session/lost-room.js — seat states Task 4: what the page does
// after the relay refuses a return to a seat ({t:"refused", key, state},
// net.status().refused / refusedState). The room may be gone: the relay
// restarted (rooms live in its memory), or a room stood empty relay.resume
// seconds and its square was freed (world-map R13; the relay's "lost" push
// then clears state.homeCode, so codes alone can't say it was mine).
//   afterRefusal({key, state}, {mine}) -> "reopen" | "home" | "list":
//   the KEY first (a final refusal is final whatever its state; seatGone /
//   noRound are a room or seat that is gone), then the state ("none": no
//   such room). Gone + mine -> "reopen" (my maze anew); gone + foreign ->
//   "home" (my maze too, never through a portal: no fee — only the line
//   says the room is gone); anything else -> "list" (the reason, the list).
//   isMyRoom(state, code, home): state: PageState; home(): this tab's own
//   code (shell.conquestCode)
const GONE = "gone", FINAL = "final";
// by key; "" is no refusal at all (net.elsewhere, a desync, a close)
const BY_KEY = {
  "refused.noRound": GONE, "refused.seatGone": GONE,
  "refused.seatTaken": FINAL, "refused.cool": FINAL, "refused.private": FINAL,
  "refused.rules": FINAL, "refused.badSeat": FINAL, "refused.noMap": FINAL,
  // the portal's own refusals (portal/controller.js REFUSED) stay its own
  "refused.fee": FINAL, "refused.clanmate": FINAL, "refused.funds": FINAL, "refused.via": FINAL,
  "": FINAL,
};
const BY_STATE = { none: GONE };
const OUTCOME = {
  [GONE]:  (mine) => (mine ? "reopen" : "home"),
  [FINAL]: () => "list",
};

export function afterRefusal({ key, state }, { mine }){
  const k = String(key || ""), st = String(state || "");
  const kind = Object.hasOwn(BY_KEY, k) ? BY_KEY[k] : Object.hasOwn(BY_STATE, st) ? BY_STATE[st] : FINAL;
  return OUTCOME[kind](!!mine);
}

// the line each outcome shows over my maze (src/lang keys; none: no line)
export const SAY = { reopen: "", home: "net.roomGoneHome", list: "" };
// final review minor: the line only once my maze really started
// (state.cur.started, session-opener.js; a start refused there opens the
// list — no "back in your own maze" over it)
export function sayOverMyMaze(state, how, say){
  const key = SAY[how], c = state.cur;
  if (key && c && c.myMaze && c.started) say(key);
}

// mine: opened as MY MAZE (state.cur.myMaze), a taken maze (state.mine),
// my starter (state.homeCode) or the tab's own code
export function isMyRoom(state, code, home){
  const c = state.cur;
  if (c && c.myMaze && code === state.curCode) return true;
  return !!code && (state.isMine(code) || code === state.homeCode || code === home());
}

// a refusal read off a session's net, decided for the room it was in
export function refusalOf(net, state, home){
  const st = net.status();
  return afterRefusal({ key: st.refused, state: st.refusedState },
                      { mine: isMyRoom(state, state.curCode, home) });
}
