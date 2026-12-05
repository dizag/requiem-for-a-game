// src/app/session/lost-room.js — a room the relay no longer has (it was
// restarted: rooms live in its memory) answers a resume or a BACK link with
// "refused.noRound". When that room was my own maze, the page opens my maze
// again instead of showing the refusal (session-hooks onDead after a drop,
// session-opener after a reload with ?room=).
//   refused: net.status().refused; code: the room; mine(code): is it mine
export function lostMyRoom(refused, code, mine){
  return refused === "refused.noRound" && !!code && !!mine(code);
}
