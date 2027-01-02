// src/config/city-landmarks.js — the landmark buildings of the city by day (kit-quarters.js draws them,
// landmark-places.js picks their blocks): each alone on a block, a paved square around it,
// or in a park on the maze's edge.
// The list's order counts: the flags' blocks take the first ones that fit (owner 2027-01-02: "beside
// every flag one of these landmark buildings"); the others spread over the rest of the maze.
//   plazaM: the paved square's least width around a building
//   reachCells: how far from a flag its building's block may begin (1: side by side, 1.5: across a corner, 3: across the ring road too, from the weave's very corner)
//   minShare: a block too small for a building shrinks it, but never below this share of its sizeM
//   list: url; sizeM: its longer side on the ground, in metres — not its height, so a slim tower asks for
//     little (heights at these sizes: Eiffel 131 m, Big Ben 120, Pisa 85); street: the model came with a
//     piece of its street, which is cut off (CITY_3D.strip); turns: the quarter turns
//     (counter-clockwise) it always keeps, so its good side is to the camera; left out, it turns as it fits
//     best; ground: "park" — it stands in one of the parks around the maze, trees about it (a maze with no
//     park deep enough gives it a block); minShare: its own, for one that is large where there is room; name: what the loading screen calls it
const NEW = "media/city/models/landmarks/";

export const CITY_LANDMARKS = Object.freeze({
  plazaM: 4, plazaColor: 0xc8bfae, reachCells: 3, minShare: 0.7,
  list: [
    { url: NEW + "eiffel.glb", sizeM: 52, name: "landmark.eiffel" },
    { url: NEW + "pisa.glb", sizeM: 46, turns: 0, name: "landmark.pisa" },
    { url: NEW + "liberty.glb", sizeM: 92, turns: 0, name: "landmark.liberty" },
    { url: NEW + "colosseum.glb", sizeM: 110, name: "landmark.colosseum" },
    { url: NEW + "basil.glb", sizeM: 92, name: "landmark.basil" },
    { url: NEW + "bigben.glb", sizeM: 18, name: "landmark.bigben" },
    { url: NEW + "christ.glb", sizeM: 118, turns: 0, ground: "park", name: "landmark.christ" },
    { url: NEW + "taj.glb", sizeM: 127, turns: 0, name: "landmark.taj" },
    { url: NEW + "salzburg.glb", sizeM: 200, minShare: 0.45, name: "landmark.salzburg" },
    { url: NEW + "sphinx.glb", sizeM: 120, turns: 0, name: "landmark.sphinx" },
    { url: NEW + "sun.glb", sizeM: 92, turns: 0, name: "landmark.sun" },
    { url: NEW + "brandenburg.glb", sizeM: 120, turns: 0, name: "landmark.brandenburg" },
    // St Alexander Nevsky, Sofia (owner 2026-12-12): the colour picture as JPEG, the shape the same
    { url: "media/city/models/nevsky.glb", sizeM: 90, street: true, name: "landmark.nevsky" },
    // Sacré-Cœur: its colour picture as JPEG 2048 like Nevsky (owner 2026-12-12: phones waited on it)
    { url: "media/city/models/sacreCoeurD.glb", sizeM: 90, minShare: 0.55, street: true, name: "landmark.sacreCoeur" },
  ],
});
