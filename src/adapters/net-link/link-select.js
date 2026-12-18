// src/adapters/net-link/link-select.js — which link carries a frame (UDP
// plan §4), one job: an open UDP link, else the WebSocket. Pure.
"use strict";

/** links: in order of preference ({isOpen()}); -> the first open one, or
    the last (the WebSocket, which reports its own failure) */
export function selectLink(links) {
  for (const l of links) if (l && l.isOpen()) return l;
  return links[links.length - 1];
}
