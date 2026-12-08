// src/app/audio/log-lines.js — a new line in the event log, for the log
// riff. The log shows its lines (each {id, ...}; ids count up, a repeat of a
// line still shown keeps its id) on every redraw; a line whose id is above
// every id seen before is new. One call to emit per redraw, however many
// lines came with it.
//   createLogLines(emit) -> {lines(list)}; emit(newLines)
export function createLogLines(emit){
  let seen = 0;
  return {
    lines(list){
      if (!Array.isArray(list)) return;
      const fresh = list.filter((l) => l && Number.isInteger(l.id) && l.id > seen);
      if (!fresh.length) return;
      seen = fresh.reduce((m, l) => Math.max(m, l.id), seen);
      emit(fresh);
    },
  };
}
