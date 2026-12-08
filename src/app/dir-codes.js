// src/app/dir-codes.js — the wire codes (1 left, 2 right, 3 back) that bring a
// hero's queued want onto a pressed compass direction; the net carries codes
// only. Mirrors the core's turn rules (code 1/2: want -/+ 1; 3: want = h + 2).
// h: heading, want: queued direction after the codes already sent, d: pressed.
export function dirCodes({ h, want }, d){
  if (d === want) return [];
  if (d === (h + 2) % 4) return [3];
  const rel = (d - want + 4) % 4;
  return rel === 1 ? [2] : rel === 3 ? [1] : [2, 2];
}
