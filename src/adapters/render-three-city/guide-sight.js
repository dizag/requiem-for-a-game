// render-three-city/guide-sight.js — where the city draws the delivery ring
// (owner 2026-12-14: "the arrow is not over the ship but down by the base
// circle"). Its centre is the raised point (over the boat as drawn,
// hud.guideUpM up); which way the arrow points, and whether the target is
// inside the ring, are measured from the ground point under the boat, so the
// lift does not skew the direction.
//   sightOf(ground, up, target, r) -> {x, y, r, ang} | null (ringAt's shape)
import { ringAt } from "../render-canvas2d/guide-ring.js";

export function sightOf(ground, up, target, r) {
  const ring = ringAt(ground, target, r);
  return ring && up ? { ...ring, x: up[0], y: up[1] } : ring;
}
