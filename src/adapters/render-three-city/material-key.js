// render-three-city/material-key.js — when two materials are painted alike, so one may stand for both
// (kits.js shares one material among a kit's models; meshes with one material are drawn together:
// static-batch.js). Each model file brings its own copy of the kit's material and of its pictures, so
// the copies are told by what they show, not by who they are. Pure: it reads the material, no three.js.
//   materialKey(mat) -> string: equal for materials drawn alike
//   pictureKey(tex)  -> string: equal for two copies of the same picture laid the same way
//     a picture is known by its name and size (a kit's files all name the kit's one colour map); a
//     picture with no name is only itself (its uuid), so it is never taken for another

const hex = (c) => (c && typeof c.getHex === "function" ? c.getHex() : "-");
const pair = (v) => (v ? `${v.x},${v.y}` : "-");

/** @param {Object|null|undefined} tex a THREE.Texture, or none */
export function pictureKey(tex) {
  if (!tex) return "-";
  const img = tex.image, who = tex.name ? `n:${tex.name}:${img?.width ?? 0}x${img?.height ?? 0}` : `u:${tex.uuid}`;
  return [who, tex.flipY ? 1 : 0, tex.wrapS, tex.wrapT, tex.channel ?? 0, tex.colorSpace ?? "", pair(tex.offset), pair(tex.repeat), tex.rotation ?? 0].join(":");
}

/** @param {Object} mat a THREE.Material */
export function materialKey(mat) {
  return [mat.name, mat.type, hex(mat.color), mat.roughness, mat.metalness, pictureKey(mat.map), mat.transparent, mat.opacity, mat.side,
          hex(mat.emissive), mat.emissiveIntensity, pictureKey(mat.emissiveMap), mat.alphaTest ?? 0, mat.vertexColors ? 1 : 0,
          pictureKey(mat.normalMap), pair(mat.normalScale)].join("|");
}
