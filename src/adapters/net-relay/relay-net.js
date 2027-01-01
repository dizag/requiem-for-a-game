// src/adapters/net-relay/relay-net.js — the Net port over the WebSocket
// relay (net-server.js). B0 T12: the network part of pac-net.js, moved to
// an ESM module that never touches a world. Globals of the page became
// parameters: the socket class (opts.WebSocket), the url, the tab id, the
// rules hash, the "is the round live" test for reconnect (opts.isLive) and
// the status sink (opts.onStatus). The old pac-net.js stays unchanged.
// opts.warm (B0 T15 regression fix): a socket the page opened early,
// {url, ws, open} — open() adopts it once when its url matches and it is
// not closing; when its open event already passed (warm.open), the
// handshake starts right away, otherwise on that event. Exactly once.
//
// What moved unchanged: strict lockstep (lockstep.js), preload on welcome,
// the resume/taker lock set-up (out/outTo/reviveAt from the bundle,
// reviveAt(me, R) or Infinity for a taker, resumeAt(C)), the per-step order
// status -> frame -> retiring/reviveAt -> step -> advance -> batchAfterStep
// -> H every 5 ticks (or after a stall), the H compare both ways, the
// reconnect (2 tries, 600 ms, {t:"resume"} on the new socket), the wire log
// (wireMax, splice 60) and the drop flag.
//
// What the app does now (no core import here — the injection choice):
//  * stepping: onTick(cb(tick, codes, cmds, stage, needHash)) — the app
//    applies stage (seat events [seat, "in"|"out"|"away"|"back"] through
//    w.applySys), then cmds, then stepTick(codes), and returns its
//    wireHash when needHash (net §6.3);
//  * catch-up: open() resolves with the bundle (cmds < C) and the app runs
//    catchup.js replayBundle(world, bundle) before pumping; a resume during
//    play calls onResume(bundle) the same way (no handler = dead).
//
// Commands (R14): {t:"X", tick, c} out; {t:"X", tick, seat, c} in from the
// others; never echoed. sendCmd mirrors the relay's acceptance rule (see
// relTop below) and refuses — returns false, applies nothing — whatever the
// relay would drop. Accepted cmds are delivered locally at the stamped tick.
// Siege Task 8 (net §6.2, named contract change): every seat sends X (the
// owner-only gate, S.ownRoom, is gone). A watcher's sendCmd is the
// commander's {t:"XC", c}: the relay hands it to the lowest live seat as
// {t:"XR", id, seat, c}; that seat's app gets it through onCarry and
// stamps it with sendCmdAs(seat, c, id) — {t:"X", tick, ref:id} out, (seat,
// c) delivered here at that tick, the others get {t:"X", tick, seat, c}
// from the relay. A request the app cannot stamp yet waits (retried every
// pump); the relay accepts its stamp while this socket holds the seat (fix
// round 1, I1) and until its hold runs out (siege answers В7: the XR / the
// bundle's carry says hold ms; the relay drops an id held that long). So I
// stamp a carry only within hold/2 of receiving it (half leaves a round
// trip of margin) and drop it unstamped after that — never a cmd here the
// relay throws away. A carry with no hold waits as before. A socket loss
// or a seat bundle clears the queue — the relay re-hands the id, I come
// back through catch-up.
// Results (net §6.5): sendOutcome(tick, r, h) -> {t:"O", tick, r, h}; the
// relay's {t:"desync", key} (the seats disagreed) kills the net.
// Admin page Task 7: opts.admin (the admin password) makes this net an
// admin watcher. open() sends {t:"admin", pass} first and only after the
// relay's ok the join (with watch, never an id, no home, no start); a
// refusal ({t:"admin", ok:false, why}) dies with refused "admin.why.<why>".
// The password is dropped once sent. {t:"names", names} (the seats' labels,
// admin watchers only) goes to opts.onNames(names). Without opts.admin
// nothing changes.
//
// The parts (one job each): relay-protocol.js (limits, message sets),
// relay-ident.js (ident hook), relay-state.js (shared state, sends, notes),
// relay-cmds.js (X / XC / carry), relay-bundles.js (welcome, C bundles),
// relay-inbox.js (message routing), relay-socket.js (open, close),
// relay-back.js (the way back to my seat), relay-pump.js (stepping, hashes,
// hidden tab), relay-api.js (the smaller asks), relay-presence.js (the
// lobby's line).
import { D } from "./lockstep.js";
import { createRelayState } from "./relay-state.js";
import { installCmds } from "./relay-cmds.js";
import { installBundles } from "./relay-bundles.js";
import { installInbox } from "./relay-inbox.js";
import { installSocket } from "./relay-socket.js";
import { installBack } from "./relay-back.js";
import { installPump } from "./relay-pump.js";
import { installApi } from "./relay-api.js";
import { installGates } from "./relay-gates.js";
import { installTelemetry } from "./relay-telemetry.js";
import { installLink } from "./relay-link.js";
import { openPresence } from "./relay-presence.js";

export { RELAY_ONLY, relayOnly, TRANSIT_T, ECON_T } from "./relay-protocol.js";

export function createRelayNet(o) {
  o = o || {};
  const R = createRelayState(o);
  installLink(R);            // the frame's way out and in (UDP plan)
  installCmds(R);
  installBundles(R);
  installInbox(R);
  installSocket(R);
  installBack(R);
  installApi(R);
  installGates(R);           // the portals lit in pairs across mazes
  installPump(R);
  installTelemetry(R);       // last: it wraps advance, setHidden, onMessage
  return R.net;
}

export { D, openPresence };
