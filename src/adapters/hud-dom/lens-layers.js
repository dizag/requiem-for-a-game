// src/adapters/hud-dom/lens-layers.js — the map lens's view (owner
// 2026-12-13): it writes each effect's numbers (src/config/lens.js) as CSS
// variables on the root, --lens-<effect>-<var>, and marks the body
// data-lens-<effect> while the store has it on. index.html's CSS shows the
// .lens-<effect> layer over the 3D map only in the desktop view.
// focus([fx, fy] | null): the boat's place on the map (fractions, from the
// 3D renderer each frame) -> --lens-x / --lens-y, the layers' clear middle;
// null: the map's middle. A move under cfg.focusStep is not written.
// allow(name) (owner 2026-12-18: the quality level may hide the blur): an
// effect shows only while the store has it on and allow says yes; the
// player's switch is not changed. paint() again when allow's answer changes.
//   mountLensLayers({root, body, cfg, store, allow?}) -> {paint(), focus(at)}
export function mountLensLayers({ root, body, cfg, store, allow = () => true }){
  for (const [name, e] of Object.entries(cfg.effects))
    for (const [num, [css, unit]] of Object.entries(cfg.vars))
      if (Object.hasOwn(e, num)) root.style.setProperty(`--lens-${name}-${css}`, e[num] + unit);
  const paint = () => { for (const name of store.names) body.toggleAttribute("data-lens-" + name, store.on(name) && allow(name)); };
  store.subscribe(paint);
  paint();
  let fx = null, fy = null;
  const pct = (f) => (Math.min(1, Math.max(0, f)) * 100).toFixed(2) + "%";
  function focus(at){
    const [x, y] = at || cfg.middle;
    if (fx !== null && Math.abs(x - fx) < cfg.focusStep && Math.abs(y - fy) < cfg.focusStep) return;
    fx = x; fy = y;
    root.style.setProperty("--lens-x", pct(x));
    root.style.setProperty("--lens-y", pct(y));
  }
  focus(null);
  return { paint, focus };
}
