// src/app/gates/mine.js — which portal this page's own ship is about to come
// out of. A picture only: it is open from the first frame, with no slow
// start of the rings (owner 2027-01-01). A guard's portal still turns first.
//   myGates(view) -> a boolean per portal, in the View's order
export function myGates(view){
  const data = view.plugins?.gates;
  if (!data) return [];
  const me = view.heroes.find((h) => h.id === view.me);
  const inside = !!me && me.alive && data.ships.includes(me.id);
  return data.gates.map((g) => inside && Math.round(me.x) === g.x && Math.round(me.y) === g.y);
}
