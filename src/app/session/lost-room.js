// src/app/session/lost-room.js — a room the relay no longer has answers a
// resume or a BACK link with "refused.noRound". It happens when the relay
// restarts (rooms live in its memory) and, more often, when my grey
// (untaken) maze stayed empty relay.resume seconds — I went into another
// maze, or the phone slept — and its square was freed (world-map R13).
// When that room was mine, the page opens my maze again instead of showing
// the refusal (session-hooks onDead after a drop, session-opener after a
// reload with ?room=).
//   state: PageState; code: the room; home(): this tab's own code fallback

// mine: a taken maze (state.mine), my starter (state.homeCode) or the
// tab's own code (shell.conquestCode)
export function isMyRoom(state, code, home){
  return !!code && (state.isMine(code) || code === state.homeCode || code === home());
}

export function lostMyRoom(refused, state, code, home){
  return refused === "refused.noRound" && isMyRoom(state, code, home);
}
