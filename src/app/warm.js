// src/app/warm.js — moved verbatim from index.html's inline <script> (task 6):
// a classic script, loaded before the modules (not defer/async), same timing.
// A ?room= link opens the relay socket here, before the module graph
// runs: the handshake overlaps the app's start-up, as on the old page
// whose classic scripts connected before load. The open event is
// recorded (W.open) so the net adopting the socket (relay-net opts.warm)
// starts its handshake exactly once. src/app/main.js hands it to the
// first room open or closes it.
if (/[?&]room=[^&]/.test(location.search)) try {
  var W = { url: (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/room",
            ws: null, open: false };
  W.ws = new WebSocket(W.url);
  W.ws.onopen = function () { W.open = true; };
  window.__PAC_WARM = W;
} catch (e) {}
