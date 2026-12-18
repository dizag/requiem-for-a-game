// render-three-city/static-look.js — which meshes static-batch.js may take, and which of them are drawn
// alike. Pure: it reads a mesh's own fields, no three.js.
//   lookOf(o) -> string: equal for meshes that may be drawn as one — the same material, shadow part and
//     kinds of numbers per point, drawn at the same turn (renderOrder) for the same cameras (layers)
//   shown(o, top) -> boolean: o is drawn at all — it and everything above it, up to and without `top`,
//     is visible (three.js skips the whole branch under a hidden one; top's own visibility is its owner's:
//     it hides the batch with it)
//   kindsOf(geometry) -> the names of the numbers per point a batch carries, in a fixed order

const KINDS = ["position", "normal", "uv", "color"];

export const kindsOf = (g) => Object.keys(g.attributes).filter((n) => KINDS.includes(n)).sort();

export const lookOf = (o) => [o.material.uuid, `${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}`, kindsOf(o.geometry).join(),
                              o.geometry.attributes.color?.itemSize ?? 0, o.renderOrder ?? 0, o.layers?.mask ?? 1].join("|");

export function shown(o, top = null) {
  for (let p = o; p && p !== top; p = p.parent) if (!p.visible) return false;
  return true;
}
