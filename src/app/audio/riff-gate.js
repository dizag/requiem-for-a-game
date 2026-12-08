// src/app/audio/riff-gate.js — the cooldown of the riffs: a kind is not
// played again within its gap (ms). Pure: every call is told the time.
//   createRiffGate({kind: gapMs}) -> {ready(kind, nowMs), played(kind, nowMs)}
//   an unknown kind has no gap.
export function createRiffGate(gaps){
  const lastAt = new Map();
  return {
    ready: (kind, now) => now - (lastAt.get(kind) ?? -Infinity) >= (gaps[kind] || 0),
    played(kind, now){ lastAt.set(kind, now); },
  };
}
