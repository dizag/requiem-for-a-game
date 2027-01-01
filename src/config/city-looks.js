// src/config/city-looks.js — the 3D city's looks, picked in Settings or in the address:
// ?render=city&look=<name> (owner 2026-12-12; owner 2026-12-14: the day city, buildings, is the default,
// the others and the classic 2D a button away; src/app/look/choice.js). Each look is only what it changes in CITY_3D
// (city-3d.js, the neon look); src/app/city-look.js lays it over. null switches a part off.
import { CITY_GUARD_LIGHTS_DAY } from "./city-guard-lights.js";

// the ready-made buildings, landmarks and trees (kit-quarters.js), shared by both building looks
const KITS = {
  yard: { color: 0x4f7a3c, minM: 12, treeEdgeM: 4 },       // the green courtyard inside a block
  trees: { capacity: 4000, spacingM: 34, edgeM: 6, trunk: { radiusM: 1.2, heightM: 5 }, crown: { radiusM: 6 },
           trunkColor: 0x6e5a48, crownColor: 0x6f9654, crownAltColor: 0x86a862,
           // the trees as models (owner 2026-12-13: "more realistic"): Kenney Nature Kit (CC0,
           // media/city/kenney/nature/License.txt), a mix of the names, on a grid of spacingM; heightM ± jitter share
           models: { dir: "media/city/kenney/nature/", names: ["tree_oak", "tree_default", "tree_pineRoundC"], spacingM: 44, heightM: 34,   // owner 2026-12-13: half as many, twice (22 m -> 31 -> 44)
           jitter: 0.4,   // each tree 34 m ± 40%
           // owner 2026-12-13: random rocks of random size in the parks too, a share of the trees' spots
           rockShare: 0.15, rockSizeM: 27.5, rockJitter: 0.55,   // owner 2026-12-13: the park rocks 150% bigger (11 m)
           // the kit's leaves are blue-green; owner 2026-12-13: "they were better green" — each material by name
           paint: { leafsGreen: 0x4f8a3a, leafsDark: 0x3d6b2c, woodBark: 0x7a5a3c, woodBarkDark: 0x5c4430 } } },
  // the one-cell-thin walls (the quays, the ghosts' house in the middle) as a row of rocks on a low
  // plinth (owner 2026-12-13: "make them with stones"); stepM between rocks, none nearer than endM to a
  // wall's end; sizeM: a rock's widest side ± jitter share; tall: that much higher than the model is
  rocks: { dir: "media/city/kenney/nature/", names: ["rock_largeA", "rock_largeC", "rock_smallA"],
           capacity: 3000, stepM: 40, endM: 4,   // half as many (20 m -> 40)
           treeShare: 0.4, sizeM: 15, jitter: 0.25, tall: 2.1,
           // the models' own brown earth and green grass were out of the day's palette (owner 2026-12-13):
           // each material by name in the plinths' stone colours (a name not here keeps its own)
           paint: { dirt: 0xa99c88, grass: 0xcfc6b4, _defaultMat: 0xb8ad9a } },
  // the portals in light grey stone, cooler than the rocks: under the warm sun the rocks' own
  // colour came out brown (owner 2027-01-01); their signs dark, until they light up
  gates: { url: "media/city/models/portal.glb",
           signs: { glow: 0x35b6ff, rest: 0, active: 1.6 }, rings: { maya: { dark: 0.74 }, zodiac: { dark: 0.74 } },
           paint: { stone_base: 0xb9c4cf, stone_maya: 0xcddbe8, stone_zodiac: 0xc0ccd8,
                    signs_base: 0x6c7480, signs_maya: 0x545c68, signs_zodiac: 0x545c68 } },
  // a quarter: buildings on square lots along every block's edge, side by side, fronts to the
  // streets, a courtyard inside. The models: Kenney city kits (CC0, media/city/kenney/<kit>/License.txt),
  // each kit one folder with its own Textures/colormap.png. Which kit a lot takes: by its block's
  // zone (distance from the board's centre, 0 middle .. 1 corner; the first zone with d <= upTo),
  // `mix` gives each kit's weight. lotM: one lot's side; fill: the share of the lot a building's
  // longest side takes (the rest is a gap to the next one); heightJitter: ± share of height
  quarter: { kind: "kits",
    kits: {
      commercial: { dir: "media/city/kenney/commercial/", names: ["building-a", "building-b", "building-c", "building-d", "building-e", "building-f", "building-g", "building-h", "building-i", "building-j", "building-k", "building-l", "building-m", "building-n"] },
      tall: { dir: "media/city/kenney/commercial/", names: ["building-skyscraper-a", "building-skyscraper-b", "building-skyscraper-c", "building-skyscraper-d", "building-skyscraper-e"] },
      suburban: { dir: "media/city/kenney/suburban/", names: ["building-type-a", "building-type-b", "building-type-c", "building-type-d", "building-type-e", "building-type-f", "building-type-g", "building-type-h", "building-type-i", "building-type-j", "building-type-k", "building-type-l", "building-type-m", "building-type-n", "building-type-o", "building-type-p", "building-type-q", "building-type-r", "building-type-s", "building-type-t", "building-type-u"] },
      industrial: { dir: "media/city/kenney/industrial/", names: ["building-a", "building-b", "building-c", "building-d", "building-e", "building-f", "building-g", "building-h", "building-i", "building-j", "building-k", "building-l", "building-m", "building-n", "building-o", "building-p", "building-q", "building-r", "building-s", "building-t", "water-tower"] },
      modular: { dir: "media/city/kenney/modular/", names: ["building-sample-house-a", "building-sample-house-b", "building-sample-house-c", "building-sample-tower-a", "building-sample-tower-b", "building-sample-tower-c", "building-sample-tower-d"] },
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
  // it; sizeM: its longest side; footShare: how much of sizeM its short side needs, for the block choice; grow: this much bigger than its block allows, onto its own square (same block, same square)
  landmarks: { plazaM: 12, footShare: 0.8, plazaColor: 0xc8bfae, list: [
    // St Alexander Nevsky, Sofia (owner 2026-12-12); first, so it always gets a block. The generated
    // model with its colour picture as JPEG (nevsky_trellis.glb → 14 MB, the shape the same)
    { url: "media/city/models/nevsky.glb", sizeM: 85, grow: 1.18, name: "landmark.nevsky" },
    // Sacré-Cœur: its colour picture as JPEG 2048 like Nevsky (owner 2026-12-12: phones waited on it; 41.7 → 19.8 MB)
    { url: "media/city/models/sacreCoeurD.glb", sizeM: 90, name: "landmark.sacreCoeur" },
    { url: "media/city/models/brandenburg_trellis.glb", sizeM: 70, name: "landmark.brandenburg" },
    { url: "media/city/models/nyBricksW_trellis.glb", sizeM: 60, name: "landmark.nyBricks" },
  ] },
  material: { metalnessScale: 0.1, roughnessMin: 0.6 },   // the generated models come out too shiny
};

// the boats as they were with the buildings: lighter, no pools of light, the maze's streets not drawn
// the ghost as it was by day: ghost5, a model with orange parts that take the ghost's colour (owner
// 2026-12-13: ghost3 is for the night map only); a phone takes its 1024 px copy (city-look.js: phone)
const OLD_BOATS = { glowPool: null, mazeStreets: null, hero: { look: { glow: 0.15, shade: 1 } },
  ghost: { model: { url: "media/city/models/vehicles/veh-ghost5.glb", glow: 0.35, shade: 1, metal: 1, glowOwn: false, neon: null },
           lights: CITY_GUARD_LIGHTS_DAY },   // the police lights of a guard after a ship, as by day
  phone: { ghost: { model: { url: "media/city/models/vehicles/veh-ghost5-phone.glb" } } } };

// the ready-made buildings (Kenney kits), three landmarks and trees, by day as they were before the
// night city: light plinths, light blue water, a pale sky (owner 2026-12-12: "further back, when
// there was the pink, right after it without the pink"); the boats as they were then
const DAY = { ...KITS, ...OLD_BOATS, skyline: null,
  plinths: {
    block: { color: 0xa99c88, topColor: 0xcfc6b4, neon: null },
    park: { color: 0x8f8a7c, topColor: 0x86b04e, neon: null },
    fence: { heightM: 0.6, insetM: 12, color: 0x9a9488, topColor: 0xb8ae9c, neon: null },   // a low gravel strip under the rocks (rocks)
  },
  yard: { ...KITS.yard, color: 0x9ccf7e },
  ground: { color: 0x7cc4cf, opacity: 1 },
  street: { canalColor: 0x6cb6c4 },
  // the sky: once pink (0xf4cfdc), then pale (0xdde8f0), then the night's dark one; owner 2026-12-13:
  // "the background from black to the light blue of the ground" (ground.color); fog: where the far
  // city starts to fade into it, where it is gone
  light: { background: 0x7cc4cf, fog: { nearM: 1600, farM: 6000 } },
};

// the egg-shaped boat with four engines that tilt (owner 2027-01-01): hull and engines in the player's colour.
// engines (engine-aim.js, engine-rig.js): the model's part names — pivot + corner the axle, parts + corner what
// turns on it, sides +1 left, -1 right; the jets blow hoverDeg back from straight down when it stands, flyDeg at
// fullSpeed cells/s; in a turn steerDegPerRate more on the outer side and less on the inner per rad/s (at most
// maxSteerDeg), easing in at settle per second. flames (hero-flames.js): colour times bright, fading to the tip
const POD = { boatUrl: "media/city/models/vehicles/own-hero-pod.glb",
  engines: { pivot: "gimbal_", parts: ["nacelle_", "nozzle_", "plume_"], sides: { fl: 1, rl: 1, fr: -1, rr: -1 },
             hoverDeg: 0, flyDeg: 50, fullSpeed: 6, steerDegPerRate: 6, maxSteerDeg: 30, settle: 9, maxStepS: 0.05 },
  flames: { plume: { color: 0x3f9dff, bright: 1.2, fade: { bottom: 0, top: 1, from: 0, to: 1 } } } };
// its speed trail starts at its two back nozzles in flight (metres, as CITY_3D.fx.trail): further out than the other boat's
const POD_TRAIL = { sternM: 28, dropM: 5, engineM: 19.5 };

export const CITY_LOOKS = Object.freeze({
  key: "look", fallback: "buildings",   // owner 2026-12-14: the day city is the default
  list: {
    // the neon towers in the maze, no city round it (the newest)
    neon: {},
    // the same, with the neon city round the maze
    "neon-city": { skyline: { around: true } },
    // by day, among the ready-made buildings (DAY)
    buildings: DAY,
    // the day city with the egg-shaped boat (POD)
    pod: { ...DAY, hero: { ...DAY.hero, ...POD }, fx: { trail: POD_TRAIL } },
  },
});
