// src/app/portal/wiring.js — SOLID split Task 16: the portal's view and
// controller, built as main.js built them (world-map Task 10: the portal's
// panels and the owner's transit notices), and the session readout the
// controller is fed once per frame.
//   o.state: PageState; o.roots: {panel, notes} (the view's DOM places);
//   o.world: src/config/world.json; o.lobby: close();
//   o.leave() -> Promise (the session's leave); o.play(pick) -> Promise;
//   o.createView / o.createController: the view and controller factories
//   (portal/view.js, portal/controller.js unless a test hands fakes).
//   Market T7: o.askMarket({code, from, side}) -> Promise of the relay's
//   {t:"market"} reply (marketIn on the lobby line); o.onMarket(msg) opens
//   the market page (Task 8; a no-op until then). o.marketMs / o.after(ms, f):
//   the wait for the reply, then it counts as refused (config wait.marketMs).
//   Market T8: this.app (join / market / home) is handed to the market page.
import { createPortalController } from "./controller.js";
import { createPortalView } from "./view.js";

// world-map Task 10: what the portal controller reads of the session
function portalReadout(state, net){
  const cur = state.cur;
  const w = cur.loop.world(), seat = cur.loop.seat(), st = net.status();
  const ps = w && w.layerState && w.layerState.portals;
  const h = w && seat >= 0 ? w.heroes[seat] : null;
  return { net, code: state.curCode, home: state.homeCode, owned: !!state.owned,
           seat, opened: cur.loop.opened(),
           parked: (ps && ps.parked) || {}, score: h ? h.score | 0 : 0, dead: !!st.dead };
}

export class PortalWiring {
  #state;

  constructor({ state, roots, world, lobby, leave, play, askMarket = async () => null, onMarket = () => {},
                marketMs = 8000, after = (ms, f) => { setTimeout(f, ms); },
                createView = createPortalView, createController = createPortalController }){
    this.#state = state;
    let portal = null;
    const view = createView(roots,
      { pick: (id) => portal.pick(id), unleash: (code, seat) => portal.unleash(code, seat) });
    const app = {
      cmd: (c) => !!state.cur && state.cur.loop.cmd(c),
      close: () => leave(),
      // the neighbour square through the portal (via: R2/R3); a refusal
      // comes back as its key (and the key's lang args). The old session dies with its seat out
      // (portalOut) and its onDead opens the list: the new room closes it,
      // as home does (Task 12's gate)
      async join(to, via){
        lobby.close();
        await play({ kind: "join", code: to.code, mode: "conquest", map: to.map, via });
        const st = state.cur && state.cur.net ? state.cur.net.status() : null;
        return st && st.dead ? { refused: st.refused, args: st.refusedArgs } : { refused: "" };
      },
      // Market T7: the lobby closes, marketIn goes out, the state opens the page
      async market(to, via){
        lobby.close();
        const NO = { refused: "refused.marketIn" };
        // a lost reply must not wedge the portal: the timeout counts as a refusal
        const m = (await Promise.race([askMarket({ code: to.code, from: via.from, side: via.side }),
                                       new Promise((r) => after(marketMs, () => r(NO)))])) || NO;
        const OPEN = { true: () => ({ refused: m.refused }), false: () => { onMarket(m); return { refused: "" }; } };
        return OPEN[!!m.refused]();
      },
      home: () => { lobby.close(); return play({ kind: "maze" }); },
      ownerNet: () => (state.cur && state.cur.net) || state.presence,
    };
    portal = createController({ view, world, app });
    this.controller = portal;
    this.app = app;   // Market T8: the market page's exits and home use the same steps
  }

  readout(net){ return portalReadout(this.#state, net); }
}

export { portalReadout };
