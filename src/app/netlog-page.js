// src/app/netlog-page.js — NetlogPage: the page's part of the network log.
// It holds the FrameMeter (started only when the log starts), gives the relay net its telemetry options
// (extra: the frame sample; local: ?netlog=1 keeps windows without the
// relay asking) and puts __netlog.download() on the window: this tab's
// windows as one JSON file. The net is found through current() only.
"use strict";

import { FrameMeter } from "./frame-meter.js";

export class NetlogPage {
  // win: the window; search: location.search; current(): the room's net or null
  constructor({ win, search, current }) {
    this.win = win;
    this.current = current;
    this.local = new URLSearchParams(search || "").get("netlog") === "1";
    this.meter = new FrameMeter({ win });
  }

  // createRelayNet's o.telemetry
  options() {
    return { local: this.local, extra: () => this.meter.sample(), onStart: () => this.meter.start() };
  }

  history() {
    const net = this.current();
    return net && net.telemetry ? net.telemetry.history() : [];
  }

  // the console's __netlog: history() and download()
  expose() {
    const win = this.win;
    win.__netlog = {
      history: () => this.history(),
      download: () => {
        const blob = new win.Blob([JSON.stringify({ at: Date.now(), ua: win.navigator.userAgent,
                                                    windows: this.history() })], { type: "application/json" });
        const a = win.document.createElement("a");
        a.href = win.URL.createObjectURL(blob);
        a.download = "netlog-client-" + Date.now() + ".json";
        a.click();
        setTimeout(() => win.URL.revokeObjectURL(a.href), 1000);
      },
    };
    return this;
  }
}
