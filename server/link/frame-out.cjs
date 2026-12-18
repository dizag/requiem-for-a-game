// frame-out.cjs — FrameOut: the one way out of a forwarded input frame
// (I, F, N, H, p) to a seated page (UDP plan §4). Its frame link when one
// is open (rtc-host.cjs), else the page's WebSocket, as today. The
// default (no linkOf) is the socket alone: the relay's behaviour without
// PAC_UDP_PORT is unchanged.
"use strict";

class FrameOut {
  /** linkOf(ws) -> {sendFrame(str) -> bool} | null */
  constructor({ linkOf = () => null } = {}) { this.linkOf = linkOf; }
  send(ws, str) {
    const l = this.linkOf(ws);
    if (l && l.sendFrame(str)) return "udp";
    ws.send(str);
    return "ws";
  }
}

module.exports = { FrameOut };
