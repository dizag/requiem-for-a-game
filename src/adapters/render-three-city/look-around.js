// render-three-city/look-around.js — the desktop camera's own state (owner 2026-12-12: "the map
// larger, even past the frame, with a camera control"): how far the north-up camera stands and
// how far the player has dragged the view off the boat. Pure numbers: no Three.js, no DOM (the
// mouse: look-input.js). The wheel zooms by a factor per notch, between minM and the distance that
// shows the whole maze; a drag moves the view on the ground; some time after the last drag the
// view glides back to the boat; a double click puts it all back.

/** @param {Object} c CITY_3D.camera.look */
export function startLook(c) { return { distM: c.startM, panX: 0, panZ: 0, idleMs: 0 }; }

/** The wheel: `notches` (+ out, - in), held between c.minM and maxM (the whole maze). */
export function zoomLook(s, notches, maxM, c) {
  const d = s.distM * Math.exp(notches * c.wheelStep);
  return { ...s, distM: Math.min(Math.max(d, c.minM), Math.max(c.minM, maxM)) };
}

/** A drag of (dx, dy) screen px at `mPerPx` metres a pixel: the ground follows the hand. */
export function dragLook(s, dx, dy, mPerPx) {
  return { ...s, panX: s.panX - dx * mPerPx, panZ: s.panZ - dy * mPerPx, idleMs: 0 };
}

/** Time passes: after c.holdMs without a drag the view glides back to the boat (c.backPerS). */
export function settleLook(s, dtMs, c) {
  const idleMs = s.idleMs + dtMs;
  if (idleMs < c.holdMs) return { ...s, idleMs };
  const k = Math.exp(-c.backPerS * dtMs / 1000);
  return { ...s, idleMs, panX: s.panX * k, panZ: s.panZ * k };
}

/** The double click: the start distance, no drag. */
export function resetLook(c) { return startLook(c); }

/** Metres of ground per screen pixel at distance distM (vertical field fovDeg, screen hPx high). */
export function metresPerPx(distM, fovDeg, hPx) {
  return 2 * distM * Math.tan(fovDeg * Math.PI / 360) / Math.max(1, hPx);
}
