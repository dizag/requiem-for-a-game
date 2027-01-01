// src/adapters/net-relay/relay-gates.js — the portals lit in pairs across
// mazes (owner 2027-01-01): net.nearGates(sides) says which edge portals my
// ship is close to, net.litGates() which of this maze's portals somebody is
// close to on the other side. A picture only; the relay's side is
// server/portal/portal-pair.cjs.
import { NEAR_BEAT_MS, NEAR_GAP_MS } from "./relay-protocol.js";

const NONE = Object.freeze([]);

// R: createRelayState's context; adds this part's functions to R and R.net
export function installGates(R){
  const { S, net } = R;
  let sent = { ws: null, key: "", at: -Infinity };   // the last "near" that left
  let lit = { ws: null, sides: NONE };               // the last "gateNear", and its socket

  // due: something new, or the beat of a ship still near one; a new socket
  // has heard nothing yet
  function due(key, at){
    const last = sent.ws === S.ws ? sent : { key: "", at: -Infinity };
    return at - last.at >= (key === last.key ? NEAR_BEAT_MS : NEAR_GAP_MS) && (key !== "" || last.key !== "");
  }

  // called on every frame; sends only when it is due. Seated only.
  net.nearGates = function (sides) {
    const key = sides.join(), at = R.now();
    if (S.dead || S.watch || S.seat < 0 || !due(key, at)) return false;
    const ok = R.sendRaw({ t: "near", sides });
    if (ok) sent = { ws: S.ws, key, at };
    return ok;
  };
  // what an old socket told does not count after a reconnect
  net.litGates = () => (lit.ws === S.ws ? lit.sides : NONE);

  R.onGateNear = (ws, m) => { if (Array.isArray(m.sides)) lit = { ws, sides: m.sides }; };
}
