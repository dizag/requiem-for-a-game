// src/app/session/lost-room.js — a room the relay no longer has answers a
// resume or a BACK link with "refused.noRound". It happens when the relay
// restarts (rooms live in its memory) and, more often, when my grey
// (untaken) maze stood empty relay.resume seconds — I went into another
// maze, or the phone slept — and its square was freed (world-map R13; the
// relay's "lost" push then clears state.homeCode, so codes alone can't say
// it was mine). Then the page opens my maze again instead of the refusal.
//   state: PageState; home(): this tab's own code (shell.conquestCode)
const NO_ROUND = "refused.noRound";

// mine: opened as MY MAZE (state.cur.myMaze), a taken maze (state.mine),
// my starter (state.homeCode) or the tab's own code
export function isMyRoom(state, code, home){
  const c = state.cur;
  if (c && c.myMaze && code === state.curCode) return true;
  return !!code && (state.isMine(code) || code === state.homeCode || code === home());
}

// after a live drop (session-hooks onDead): only my own maze reopens; a
// foreign room shows the plain reason
export function lostLive(refused, state, net, home){
  return refused === NO_ROUND && !!state.cur && state.cur.net === net && isMyRoom(state, state.curCode, home);
}

// on a reload's BACK link (?room=&seat=) or a pick of my own code: my maze
// anew — the seat went with the room
export function lostOnReturn(refused, pick, state, home){
  return refused === NO_ROUND && (pick.resumeSeat != null || isMyRoom(state, state.curCode, home));
}
