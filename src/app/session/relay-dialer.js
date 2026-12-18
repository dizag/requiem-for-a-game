// src/app/session/relay-dialer.js — opens a room's relay socket (final
// review I2: SessionOpener's relay deps as one collaborator). The socket's
// pushes go to the page's routers.
// deps: relay {url, rulesHex, plugins, ident?, onIdent?, waitReply?}; createRelayNet; onSignal(m),
// onTransit(m), onMap(m) (world-map Task 11: my world map).
import { requireDeps } from "./require-deps.js";

export class RelayDialer {
  #relay; #createRelayNet; #onSignal; #onTransit; #onMap;

  constructor(deps){
    requireDeps("RelayDialer", deps, { fns: ["createRelayNet", "onSignal", "onTransit", "onMap"],
                                       objs: ["relay"] });
    this.#relay = deps.relay; this.#createRelayNet = deps.createRelayNet;
    this.#onSignal = deps.onSignal; this.#onTransit = deps.onTransit; this.#onMap = deps.onMap;
  }

  // url: the pick's relay (default this host's); id: the tab's CID; warm:
  // the ?room= socket index.html opened (or null); isLive() -> the loop runs
  dial({ url, id, warm, isLive }){
    const relay = this.#relay;
    return this.#createRelayNet({
      url: url || relay.url,
      id, rulesHex: relay.rulesHex, plugins: relay.plugins, warm,
      // Task 10: the ident hooks only when the page has them (none: today's options)
      ...(relay.ident ? { ident: relay.ident, onIdent: relay.onIdent, waitReply: relay.waitReply } : {}),
      ...(relay.telemetry ? { telemetry: relay.telemetry } : {}),   // the network log (netlog-page.js)
      // UDP plan: a seated page offers a DataChannel for its frames (?udp=0: never)
      ...(relay.udp ? { udp: true, RTCPeerConnection: relay.udp } : {}),
      isLive,
      onSignal: (m) => this.#onSignal(m),
      onTransit: (m) => this.#onTransit(m),
      onMap: (m) => this.#onMap(m),
    });
  }
}
