// src/adapters/net-link/rtc-frame-link.js — the FrameLink port over a
// WebRTC DataChannel to the relay (UDP plan §1-2), one job: the channel's
// life (offer, answer, candidates, open, close) and its datagrams.
// Unordered, no retransmits: a lost frame is healed by the lock (the
// batch tail, NACK), never by the channel. The signalling goes through
// the injected signal(m) (the room's WebSocket, relay-link.js); the
// relay's answers come back through onSignal(m). No socket code here.
//   RTC        the RTCPeerConnection class (the browser's, or a test's)
//   signal(m)  sends {t:"rtc-offer", sdp} / {t:"rtc-ice", c, mid}
//   onData(s)  a datagram's text
//   onState(s) "open" | "closed" (once each; closed after a failed start too)
// openMs: no open channel by then = closed (the WebSocket carries on).
"use strict";

export const RTC_T = new Set(["rtc-answer", "rtc-ice", "rtc-off"]);

export function createRtcFrameLink({ RTC, signal, onData, onState, setTimer, clearTimer, openMs = 4000 }) {
  let pc = null, dc = null, state = "new", timer = 0;
  const later = [];                 // candidates that came before the answer
  function finish(s) {
    if (state === "closed") return;
    const wasOpen = state === "open";
    state = "closed";
    if (timer) { clearTimer(timer); timer = 0; }
    try { if (dc) dc.close(); } catch (e) {}
    try { if (pc) pc.close(); } catch (e) {}
    dc = pc = null;
    if (onState) onState("closed", { wasOpen, why: s });
  }
  const link = {
    kind: "rtc",
    state: () => state,
    isOpen: () => state === "open" && !!dc && dc.readyState === "open",
    /** offer a channel to the relay; false when this page has no WebRTC */
    start() {
      if (state !== "new") return false;
      if (typeof RTC !== "function") { state = "closed"; return false; }
      state = "connecting";
      try {
        pc = new RTC({ iceServers: [] });
        dc = pc.createDataChannel("frames", { ordered: false, maxRetransmits: 0 });
      } catch (e) { finish("create"); return false; }
      dc.binaryType = "arraybuffer";
      dc.onopen = () => {
        if (state !== "connecting") return;
        state = "open";
        if (timer) { clearTimer(timer); timer = 0; }
        if (onState) onState("open");
      };
      dc.onclose = () => finish("dc-close");
      dc.onmessage = (e) => { if (state === "open") onData(typeof e.data === "string" ? e.data : new TextDecoder().decode(e.data)); };
      pc.onicecandidate = (e) => {
        const c = e && e.candidate;
        if (c && c.candidate) signal({ t: "rtc-ice", c: c.candidate, mid: c.sdpMid == null ? "0" : String(c.sdpMid) });
      };
      pc.onconnectionstatechange = () => {
        const s = pc && pc.connectionState;
        if (s === "failed" || s === "closed") finish("pc-" + s);
      };
      timer = setTimer(() => { timer = 0; if (state === "connecting") finish("timeout"); }, openMs);
      pc.createOffer()
        .then((o) => pc && pc.setLocalDescription(o))
        .then(() => { if (pc && state === "connecting") signal({ t: "rtc-offer", sdp: pc.localDescription.sdp }); })
        .catch(() => finish("offer"));
      return true;
    },
    /** the relay's {t:"rtc-answer", sdp} / {t:"rtc-ice", c, mid} / {t:"rtc-off"} */
    onSignal(m) {
      if (!pc || state !== "connecting" && state !== "open") return;
      if (m.t === "rtc-off") { finish("off"); return; }
      if (m.t === "rtc-answer" && typeof m.sdp === "string") {
        pc.setRemoteDescription({ type: "answer", sdp: m.sdp })
          .then(() => { for (const c of later.splice(0)) addIce(c); })
          .catch(() => finish("answer"));
        return;
      }
      if (m.t === "rtc-ice" && typeof m.c === "string") {
        if (!pc.remoteDescription) later.push(m); else addIce(m);
      }
    },
    send(str) {
      if (!link.isOpen()) return false;
      try { dc.send(str); return true; } catch (e) { return false; }
    },
    close(why) { finish(why || "close"); },
  };
  function addIce(m) {
    if (!pc) return;
    pc.addIceCandidate({ candidate: m.c, sdpMid: m.mid || "0" }).catch(() => {});
  }
  return link;
}
