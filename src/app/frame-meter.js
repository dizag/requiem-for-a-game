// src/app/frame-meter.js — FrameMeter: how smoothly this page draws, for the
// network log (relay-telemetry.js asks sample() through o.telemetry.extra).
// Its own requestAnimationFrame chain measures the frame gaps (dt), a
// PerformanceObserver counts long tasks where the browser has them, and
// performance.memory (Chrome) gives the heap. It knows nothing of the net.
"use strict";

export class FrameMeter {
  // win: the page's window (requestAnimationFrame, PerformanceObserver,
  // performance, document); absent parts are skipped
  constructor({ win }) {
    this.win = win;
    this.last = 0; this.running = false;
    this.reset();
    this.lt = { n: 0, ms: 0, max: 0 };
    this.ltOn = false;
  }

  reset() { this.n = 0; this.d50 = 0; this.d100 = 0; this.d250 = 0; this.dMax = 0; }

  // one frame gap in ms (the rAF chain calls it; tests call it directly)
  note(dt) {
    this.n++;
    if (dt > 50) this.d50++;
    if (dt > 100) this.d100++;
    if (dt > 250) this.d250++;
    if (dt > this.dMax) this.dMax = dt;
  }

  start() {
    const win = this.win;
    if (this.running || !win) return this;
    this.running = true;
    if (typeof win.requestAnimationFrame === "function") {
      const step = (t) => {
        if (!this.running) return;
        // a hidden tab draws nothing: its gap is the hidden time, not a slow frame
        const hidden = win.document && win.document.hidden;
        if (this.last && !hidden) this.note(t - this.last);
        this.last = hidden ? 0 : t;
        win.requestAnimationFrame(step);
      };
      win.requestAnimationFrame(step);
    }
    try {
      const PO = win.PerformanceObserver;
      if (PO && PO.supportedEntryTypes && PO.supportedEntryTypes.includes("longtask")) {
        new PO((list) => {
          for (const e of list.getEntries()) {
            this.lt.n++; this.lt.ms += e.duration;
            if (e.duration > this.lt.max) this.lt.max = e.duration;
          }
        }).observe({ type: "longtask" });
        this.ltOn = true;
      }
    } catch (e) { /* no long tasks here (Safari, Firefox) */ }
    return this;
  }

  stop() { this.running = false; }

  // this window's numbers, then a new window
  sample() {
    const out = { n: this.n, d50: this.d50, d100: this.d100, d250: this.d250, dMax: Math.round(this.dMax) };
    if (this.ltOn) { out.lt = this.lt.n; out.ltMs = Math.round(this.lt.ms); out.ltMax = Math.round(this.lt.max); }
    const mem = this.win && this.win.performance && this.win.performance.memory;
    if (mem && mem.usedJSHeapSize) out.heapMB = Math.round(mem.usedJSHeapSize / 1048576);
    this.reset();
    this.lt = { n: 0, ms: 0, max: 0 };
    return out;
  }
}
