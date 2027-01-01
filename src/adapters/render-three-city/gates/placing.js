// src/adapters/render-three-city/gates/placing.js — how each kind of portal
// stands. Pure: (view, gate) -> {kind, x, y, turn}; x, y in cells,
// turn about the vertical axis (0: the opening looks along +x).
import { houseMiddle } from "../../render-canvas2d/house-middle.js";
import { facing } from "./facing.js";

const PLACE = {
  // the centre one stands in the middle of the guards' house, across the
  // screen: its opening looks at the viewer, to the south (owner 2027-01-01)
  centre: (view, gate) => ({ ...houseMiddle(view, gate), turn: -Math.PI / 2 }),
  edge: (view, gate) => ({ x: gate.x, y: gate.y, turn: facing(view, gate) }),
};

/** Where the view's portals are, as one text: it changes when they become known or move. */
export const gatePlaces = (view) => (view.plugins?.gates?.gates ?? []).map((g) => `${g.x},${g.y},${!!g.centre}`).join(" ");

export function placing(view, gate){
  const kind = gate.centre ? "centre" : "edge";
  return { kind, ...PLACE[kind](view, gate) };
}
