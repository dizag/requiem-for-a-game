// render-three-city/fx/fx-table.js — which effects each event starts (fx.js): a blast is fire,
// smoke and sparks (fx-blast.js) with an electric shockwave (fx-shock.js); an eaten ghost an
// electric burst in its colour (its model fades out in ghosts.js); a ship that
// appears or leaves a shockwave only, no fire (owner 2027-01-01); a jump a ring where it lands.
// Each maker: (kit, ev, cfg CITY_3D.fx) -> { update(dt) -> alive, dispose() }.
import { makeBlast } from "./fx-blast.js";
import { makeShock } from "./fx-shock.js";
import { SpeedTrail } from "./fx-trail.js";
import { PowerAura } from "./fx-aura.js";

export const MAKERS = {
  blast: [(k, e, c) => makeBlast(k, e, c, "bomb"), (k, e, c) => makeShock(k, e, c, "bomb")],
  zap:   [(k, e, c) => makeShock(k, e, c, "ghost")],
  appear: [(k, e, c) => makeShock(k, e, c, "ship")],
  leave: [(k, e, c) => makeShock(k, e, c, "ship")],
  jump:  [(k, e, c) => makeShock(k, e, c, "land")],
};

/** A speed trail for one hero (fx-trail.js). */
export const makeTrail = (kit, cfg) => new SpeedTrail(kit, cfg);

/** The electric aura round a hero on power (fx-aura.js). */
export const makeAura = (kit, cfg) => new PowerAura(kit, cfg);
