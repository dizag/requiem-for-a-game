// render-three-city/flame-parts.js — which parts of a boat are its jets (by the material names in
// CITY_3D.hero.flames), and lighting them or putting them out. How a jet looks: hero-flames.js.
//   isFlame(part, flames) -> boolean
//   flamesOf(body, flames) -> { burn(on) }  one boat's jets; a boat with none: does nothing
export const isFlame = (o, flames) => !!o.isMesh && Object.hasOwn(flames ?? {}, o.material.name);

export function flamesOf(body, flames) {
  const jets = [];
  body.traverse((o) => { if (isFlame(o, flames)) jets.push(o); });
  return { burn(on) { for (const o of jets) o.visible = on; } };
}
