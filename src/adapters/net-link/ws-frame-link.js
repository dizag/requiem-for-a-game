// src/adapters/net-link/ws-frame-link.js — the FrameLink port over the
// room's WebSocket (today's path), one job: send a frame on the socket.
// FrameLink: { kind, isOpen(), send(str) -> bool }
"use strict";

/** wsOf(): the room's socket now (it changes on a reconnect) */
export function createWsFrameLink(wsOf) {
  return {
    kind: "ws",
    isOpen() { const ws = wsOf(); return !!ws && ws.readyState === 1; },
    send(str) {
      const ws = wsOf();
      if (!ws || ws.readyState !== 1) return false;
      try { ws.send(str); return true; } catch (e) { return false; }
    },
  };
}
