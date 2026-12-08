// render-canvas2d/ui-scale.js — the screen-space UI (banners, overlay texts,
// emblems, P labels, the minimap) at the surface's UI scale u. The desktop
// surface is CSS px x devicePixelRatio (the app's surface.js), so its UI is
// drawn x u to keep its CSS size; the mobile surface has u = 1.
// inUi(ctx, u, draw): draw() under ctx.scale(u, u) — it draws in UI units
//   (the surface's W / u, H / u; a point p at p / u). u = 1 is no scale at all
//   (the same calls as without this helper).
// atUi(p, u) -> the point p in UI units.
export function inUi(ctx, u, draw){
  if (u === 1) return draw();
  ctx.save();
  ctx.scale(u, u);
  try { return draw(); } finally { ctx.restore(); }
}
export const atUi = (p, u) => [p[0] / u, p[1] / u];
