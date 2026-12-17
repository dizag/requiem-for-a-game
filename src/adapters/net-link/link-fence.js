// src/adapters/net-link/link-fence.js — the fence (UDP plan §3), one job:
// a datagram never overtakes a WebSocket message its sender sent first.
// TCP kept X / BACK / V / cut before the frames sent after them; a frame
// that came by UDP first would run a tick without its X. So a datagram
// whose f (the sender's WebSocket count when it left) is past what this
// side has received on the socket waits here until the socket catches up.
// A datagram held longer than holdMs (or pushed out by max) is dropped:
// frames are idempotent and their loss heals (the batch tail, NACK).
// Pure; shared by the page and the relay.
"use strict";

/** deliver(env): the frame's way in; seen(): what the socket has brought
    so far (already on the sender's count); now(): ms */
export function createFence({ deliver, seen, now, holdMs = 2000, max = 256 }) {
  let held = [];
  let dropped = 0;
  function drain() {
    if (!held.length) return;
    const n = seen(), t = now(), keep = [];
    for (const h of held) {
      if (h.env.f <= n) deliver(h.env);
      else if (t - h.at > holdMs) dropped++;
      else keep.push(h);
    }
    held = keep;
  }
  return {
    /** env -> true when delivered now, false when held */
    offer(env) {
      drain();
      if (env.f <= seen()) { deliver(env); return true; }
      if (held.length >= max) { held.shift(); dropped++; }
      held.push({ env, at: now() });
      return false;
    },
    drain,
    held: () => held.length,
    dropped: () => dropped,
    clear() { held = []; },
  };
}
