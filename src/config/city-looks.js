// src/config/city-looks.js — the 3D city's looks, picked in the address: ?render=city&look=<name>
// (owner 2026-12-12: "a parameter in the address to switch between all the versions"; with no
// render=city the game is the 2D canvas). Each look is only what it changes in CITY_3D
// (city-3d.js, the neon look); src/app/city-look.js lays it over. null switches a part off.
// the ready-made buildings, landmarks and trees (kit-quarters.js), shared by both building looks
const KITS = {
  yard: { color: 0x4f7a3c, minM: 12, treeEdgeM: 4 },       // the green courtyard inside a block
  trees: { capacity: 4000, spacingM: 34, edgeM: 6, trunk: { radiusM: 1.2, heightM: 5 }, crown: { radiusM: 6 },
           trunkColor: 0x6e5a48, crownColor: 0x6f9654, crownAltColor: 0x86a862 },
  // a quarter: buildings on square lots along every block's edge, side by side, fronts to the
  // streets, a courtyard inside. The models: Kenney city kits (CC0, docs/research/city-maze/assets/kenney/<kit>/License.txt),
  // each kit one folder with its own Textures/colormap.png. Which kit a lot takes: by its block's
  // zone (distance from the board's centre, 0 middle .. 1 corner; the first zone with d <= upTo),
  // `mix` gives each kit's weight. lotM: one lot's side; fill: the share of the lot a building's
  // longest side takes (the rest is a gap to the next one); heightJitter: ± share of height
  quarter: { kind: "kits",
    kits: {
      commercial: { dir: "docs/research/city-maze/assets/kenney/commercial/", names: ["building-a", "building-b", "building-c", "building-d", "building-e", "building-f", "building-g", "building-h", "building-i", "building-j", "building-k", "building-l", "building-m", "building-n"] },
      tall: { dir: "docs/research/city-maze/assets/kenney/commercial/", names: ["building-skyscraper-a", "building-skyscraper-b", "building-skyscraper-c", "building-skyscraper-d", "building-skyscraper-e"] },
      suburban: { dir: "docs/research/city-maze/assets/kenney/suburban/", names: ["building-type-a", "building-type-b", "building-type-c", "building-type-d", "building-type-e", "building-type-f", "building-type-g", "building-type-h", "building-type-i", "building-type-j", "building-type-k", "building-type-l", "building-type-m", "building-type-n", "building-type-o", "building-type-p", "building-type-q", "building-type-r", "building-type-s", "building-type-t", "building-type-u"] },
      industrial: { dir: "docs/research/city-maze/assets/kenney/industrial/", names: ["building-a", "building-b", "building-c", "building-d", "building-e", "building-f", "building-g", "building-h", "building-i", "building-j", "building-k", "building-l", "building-m", "building-n", "building-o", "building-p", "building-q", "building-r", "building-s", "building-t", "water-tower"] },
      modular: { dir: "docs/research/city-maze/assets/kenney/modular/", names: ["building-sample-house-a", "building-sample-house-b", "building-sample-house-c", "building-sample-tower-a", "building-sample-tower-b", "building-sample-tower-c", "building-sample-tower-d"] },
    },
    zones: [
      { upTo: 0.3, mix: { tall: 3, commercial: 4, modular: 1 } },
      { upTo: 0.65, mix: { commercial: 3, modular: 2, suburban: 2, industrial: 1 } },
      { upTo: 1, mix: { suburban: 4, industrial: 2, modular: 1 } },
    ],
    // a dreamlike city: each building's colour map repainted by one palette (palette-math.js
    // repaint: hueDeg turns the colour wheel, sat scales saturation, lift pulls toward white,
    // tint mixed in by tintShare); weights: how often each; a name with no entry in `list`
    // keeps the kit's own colours (kenney here: its own, only softened)
    palettes: {
      weights: { kenney: 2, rose: 3, mint: 2, lavender: 3, peach: 2, dusk: 1 },
      list: {
        kenney: { sat: 0.75, lift: 0.12 },
        rose: { hueDeg: -20, sat: 0.55, lift: 0.32, tint: 0xf6c9d4, tintShare: 0.18 },
        mint: { hueDeg: 130, sat: 0.45, lift: 0.36, tint: 0xcdeedd, tintShare: 0.15 },
        lavender: { hueDeg: 200, sat: 0.5, lift: 0.32, tint: 0xd9cff2, tintShare: 0.18 },
        peach: { hueDeg: 18, sat: 0.6, lift: 0.3, tint: 0xf7dcc3, tintShare: 0.15 },
        dusk: { hueDeg: 240, sat: 0.55, lift: 0.15, tint: 0xa898c8, tintShare: 0.15 },
      },
    },
    lotM: 54, fill: 0.7, heightJitter: 0.12, marginM: 2, fallbackColor: 0xc9b9a4,
  },
  // the generated models (the landmarks) carry a piece of street (asphalt, cars, lamps): drop what lies in the
  // bottom cutShare of the height and what is outside the footprint of the part above coreShare
  strip: { cutShare: 0.05, coreShare: 0.35, marginShare: 0.04 },
  // here and there a building alone on a block of its own size, a paved square plazaM wide around
  // it; sizeM: its longest side; footShare: how much of sizeM its short side needs, for the block choice
  landmarks: { plazaM: 12, footShare: 0.8, plazaColor: 0xc8bfae, list: [
    { url: "docs/research/city-maze/assets/models/sacreCoeurD_trellis.glb", sizeM: 90 },
    { url: "docs/research/city-maze/assets/models/brandenburg_trellis.glb", sizeM: 70 },
    { url: "docs/research/city-maze/assets/models/nyBricksW_trellis.glb", sizeM: 60 },
  ] },
  material: { metalnessScale: 0.1, roughnessMin: 0.6 },   // the generated models come out too shiny
};

// the boats as they were with the buildings: lighter, no pools of light, the maze's streets not drawn
const OLD_BOATS = { glowPool: null, mazeStreets: null, hero: { look: { glow: 0.15, shade: 1 } }, ghost: { model: { glow: 0.35, shade: 1 } } };

export const CITY_LOOKS = Object.freeze({
  key: "look", fallback: "buildings",
  list: {
    // the neon towers in the maze, no city round it (the newest)
    neon: {},
    // the same, with the neon city round the maze
    "neon-city": { skyline: { around: true } },
    // the ready-made buildings (Kenney kits), three landmarks and trees, the night city round the
    // maze with its glowing streets; the boats as they were then (lighter, no pools of light)
    // the ready-made buildings (Kenney kits), three landmarks and trees, by day as they were before the
    // night city: light plinths, light blue water, a pale sky (owner 2026-12-12: "further back, when
    // there was the pink, right after it without the pink"); the boats as they were then
    buildings: { ...KITS, ...OLD_BOATS, skyline: null,
      plinths: {
        block: { color: 0xa99c88, topColor: 0xcfc6b4, neon: null },
        park: { color: 0x8f8a7c, topColor: 0x86b04e, neon: null },
        fence: { color: 0x9a9488, topColor: 0xd8ccb0, neon: null },
      },
      yard: { ...KITS.yard, color: 0x9ccf7e },
      ground: { color: 0x7cc4cf, opacity: 1 },
      street: { canalColor: 0x6cb6c4 },
      // the sky: once pink (0xf4cfdc), now pale; fog: where the far city starts to fade, where it is gone
      light: { background: 0xdde8f0, fog: { nearM: 1600, farM: 6000 } },
    },
    // the same buildings at night, round them the neon night city with its glowing streets, dark
    // plinths with a neon rim (the version just before the neon towers)
    "buildings-night": { ...KITS, ...OLD_BOATS,
      plinths: {
        block: { color: 0x161a2b, topColor: 0x20263d, neon: { style: "band", color: 0x19c8ff, outsetM: 1.6, topShare: 0.6, glow: null } },
        park: { topColor: 0x3d6230, neon: { style: "band", color: 0x19c8ff, outsetM: 1.6, topShare: 0.6, glow: null } },
        fence: { neon: { style: "band", color: 0xff2bd6, outsetM: 1.6, topShare: 0.6 } },
      },
      // the old city round the maze: black walls, windows each its own tone, the streets glowing
      skyline: { around: true, body: 0x05070f, tint: 0,
                 roof: { innerGlow: 0.5, panelGlow: 0.5, rimGlow: 1 },
                 windows: { widthM: 6, floorM: 7, lit: 0.22, frame: [0.18, 0.3], power: 0.65, neonMix: 0, spread: 0.46 },
                 streets: { colors: [0xff2bd6, 0x19c8ff], edgeM: 14, glowM: 3, power: 0.45, carM: 60, carMps: 40 } },
    },
  },
});
