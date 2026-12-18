// render-three-city/static-plan.js — which still meshes may be drawn as one (owner 2026-12-18: "the map,
// a big object, burdens weaker machines"). Every house and lawn is its own draw call, though none of them
// ever moves. Meshes that look alike (same material, same shadow part, same kinds of numbers per point)
// and stand in the same square of the ground go together; the square keeps a batch small on the ground,
// so one that is out of the camera's sight is still skipped whole. Pure: no three.js here.
//   planBatches(items, {tileM, maxTriangles}) -> number[][]  (indices of items; only groups of 2 or more)
//     item: {look: any key that is equal for meshes drawn alike, x, z: where it stands (m), triangles}
//     a mesh over maxTriangles is left alone (a landmark: big enough to be worth its own call and culling)

export function planBatches(items, { tileM, maxTriangles = Infinity }) {
  const groups = new Map();
  items.forEach((it, i) => {
    if (!(it.triangles > 0) || it.triangles > maxTriangles) return;
    const key = `${it.look}|${Math.floor(it.x / tileM)}|${Math.floor(it.z / tileM)}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(i);
  });
  return [...groups.values()].filter((g) => g.length > 1);
}
