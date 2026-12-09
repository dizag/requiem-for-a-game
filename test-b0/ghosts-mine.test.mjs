// ghosts-mine.test.mjs — src/app/ghosts-mine.js and its two readers.
// Owner 2026-12-09: in my own maze, while I hold every flag, the ghosts are
// mine: no red frame when one comes near (and no danger riff). Once an
// attacker takes a flag (or it goes neutral), they are no longer mine, and
// the frame comes back; when I hold them all again, it stops.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ghostsMine } from "../src/app/ghosts-mine.js";
import { threatDistance } from "../src/app/audio/danger.js";
import { drawHints } from "../src/adapters/render-canvas2d/overlays.js";

const towers = (...holders) => ({ towers: holders.map((h, i) => ({ x: i, y: 0, holder: h, ready: true })), shield: [] });
// my hero (seat 0) at (5,5), a ghost one cell away
const V = (o = {}) => ({ state: "play", mode: "owned", me: 0, watching: null, net: null, simMs: 0,
  conquest: { ownerSeat: 0 }, siege: towers(0, 0, 0),
  heroes: [{ x: 5, y: 5, alive: true, pow: 0, shield: false, h: 0, want: 0, moving: true }],
  ghosts: [{ x: 5, y: 6, eaten: false, see: { maze: true, minimap: true } }], ...o });

test("ghostsMine: the owner holding every flag", () => {
  assert.equal(ghostsMine(V()), true);
  assert.equal(ghostsMine(V({ siege: towers(0, 3, 0) })), false, "an attacker took a flag");
  assert.equal(ghostsMine(V({ siege: towers(0, -1, 0) })), false, "a flag gone neutral");
  assert.equal(ghostsMine(V({ me: 1 })), false, "I am the attacker");
  assert.equal(ghostsMine(V({ mode: "conquest", siege: null })), false, "not an owned maze");
  assert.equal(ghostsMine(V({ siege: null })), true, "an owned maze with no flags");
  assert.equal(ghostsMine(V({ conquest: null })), false);
  assert.equal(ghostsMine(null), false);
});

// a canvas that counts the frame's rectangles
function fakeCtx(){
  const c = { rects: 0, strokeRect(){ c.rects++; } };
  for (const f of ["fillText", "beginPath", "moveTo", "lineTo", "stroke", "fillRect"]) c[f] = () => {};
  return c;
}
const T = { hud: { font: "x", queued: "#fff", wallWarn: "#fff", dangerOuter: "255,0,0", dangerInner: "255,0,0" } };
const cam = { queued: () => "", wall: () => "" };
const frame = (v) => { const c = fakeCtx(); drawHints(c, T, v, v.heroes[v.me], cam, (k) => k, 400, 400, ghostsMine(v)); return c.rects > 0; };

test("the red frame: not while my ghosts are mine; back once a flag is taken", () => {
  assert.equal(frame(V()), false);
  assert.equal(frame(V({ siege: towers(0, 3, 0) })), true);
  assert.equal(frame(V({ me: 1, heroes: [{}, { x: 5, y: 5, alive: true, pow: 0, h: 0, want: 0, moving: true }] })), true, "the attacker sees it");
  assert.equal(frame(V({ mode: "conquest", conquest: { ownerSeat: -1 }, siege: null })), true, "outside an owned maze as before");
});

test("the danger riff follows the same rule", () => {
  assert.equal(threatDistance(V()), Infinity);
  assert.equal(threatDistance(V({ siege: towers(0, 3, 0) })), 1);
});
