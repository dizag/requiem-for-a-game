// render-three-city/fx/fx-warm.js — one of every effect made ahead, on a hidden shelf (gpu-warm.js
// warmShelf; owner 2026-12-18: the game is heavy on older machines). The first blast, shock, trail
// or aura used to build its shaders the moment it went off, and the game stopped then; these stand-ins
// are never drawn, but their shaders are built with the scene's and kept while they stay.
// Made through the same table as the real ones (fx-table.js), so a new effect is warmed too.
import { warmShelf } from "../gpu-warm.js";

// a stand-in event at the origin, with every field a maker reads (fx.js #inMetres)
const STANDIN = { x: 0, y: 0, z: 0, ground: 0, cells: [{ x: 0, z: 0 }], from: { x: 0, z: 0 }, color: 0x66ccff };

/**
 * @param {import("./fx-kit.js").FxKit} kit  @param {Object} cfg CITY_3D.fx
 * @param {{ makers: Object<string, Function[]>, lasting: Function[] }} table  makers: by event kind
 *        (kit, ev, cfg); lasting: (kit, cfg) -> a trail or an aura
 * @returns {{ dispose(): void }}
 */
export function warmFx(kit, cfg, table) {
  const shelf = warmShelf(kit.scene);
  // the kit as the effects see it, but what they add goes on the shelf and they light nothing
  const quiet = Object.create(kit, { scene: { value: shelf.group }, flash: { value: () => {} } });
  const made = [];
  const keep = (make) => { try { made.push(make()); } catch (e) { console.warn("fx-warm:", e?.message ?? e); } };   // a stand-in that fails only warms less
  for (const [kind, list] of Object.entries(table.makers))
    for (const make of list) keep(() => make(quiet, { ...STANDIN, kind }, cfg));
  for (const make of table.lasting) keep(() => make(quiet, cfg));
  return { dispose() { for (const e of made) e.dispose(); shelf.dispose(); } };
}
