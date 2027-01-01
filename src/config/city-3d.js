import { CITY_GATES } from "./city-gates.js";

// src/config/city-3d.js — the 3D city renderer's numbers (src/adapters/render-three-city).
// Metres in the scene; one maze cell is `cellM` metres. Colours are 0xRRGGBB.
// The render choice: ?render=city in the page address (the 2D canvas stays the default).
export const CITY_3D = Object.freeze({
  query: { key: "render", value: "city" },
  cellM: 40,                         // one maze cell
  gates: CITY_GATES,                 // the portals (city-gates.js)
  // the graphics card: maxDpr the sharpest the 3D canvas gets (x the screen's CSS px); lostReloadS how
  // long the picture may stay lost (black) before the page reloads itself
  gpu: { antialias: true, maxDpr: 3, lostReloadS: 4 },
  // the models' downloads (model-loads.js): the game starts only when all are in, so one that gets no
  // byte for stallMs is asked for again, up to tries asks in all (owner 2026-12-12: a phone got stuck)
  load: { stallMs: 15000, tries: 3 },
  // the heavy models' lighter shapes on a lower quality level (owner 2026-12-18: the map burdens weaker
  // machines; render-three-city/model-thin.js, the level's detailM in src/config/quality.js): only a mesh of
  // minTriangles or more is made lighter (the landmarks, the ghost: 55 000 - 440 000 each; a house has a few
  // hundred), and only when it keeps no more than keepShare of its triangles
  thin: { minTriangles: 20000, keepShare: 0.8 },
  // the houses and lawns of a quarter never move, so those that share a material and stand in the same
  // tileM square of the ground are drawn as one (render-three-city/static-batch.js); the square keeps a batch
  // small enough to be skipped when it is out of sight. A mesh over maxTriangles stays on its own (a landmark)
  batch: { tileM: 640, maxTriangles: 20000 },
  // on a phone (owner 2026-12-12: iPhone 17 + Chrome went black — the phone ran out of graphics
  // memory: a 3x screen, 4096 px shadows): laid over the look (app/city-look.js), lighter
  phone: { gpu: { antialias: false, maxDpr: 2 }, light: { shadowMapPx: 1024 }, decal: { anisotropy: 2 },
           // the same ghost with 1024 px pictures (11 MB, not 20): the whole one froze the phone while loading
           ghost: { model: { url: "media/city/models/vehicles/veh-ghost3-phone.glb" } } },
  // the wall rectangles (render-three-city/wall-rects.js): a block is a stone plinth with houses on it,
  // a block on the map's edge a park, a one-cell-thin rectangle a low quay with a parapet
  plinths: {
    // night (owner 2026-12-12: the light plinths did not sit well): dark stone, a neon rim (neon:
    // style band - outsetM past the plinth, from the ground to topShare of its height, well under
    // the top so it never flickers through; style frame - a line frameM wide round the top, liftM
    // over it; see maze-mesh.js RIM_STYLES; glow: a soft light on the ground round it, fading over
    // about m metres, its colour times power, liftM up - plinth-glow.js)
    block: { heightM: 3, insetM: 8, color: 0x161a2b, topColor: 0x20263d, neon: { style: "band", color: 0x0b4a28, outsetM: 1.6, topShare: 0.6, glow: { m: 5, power: 0.9, liftM: 0.15 } } },
    park: { heightM: 2, insetM: 1, color: 0x161a2b, topColor: 0x20263d, neon: { style: "band", color: 0x0b4a28, outsetM: 1.6, topShare: 0.6, glow: { m: 5, power: 0.9, liftM: 0.15 } } },
    // fence (the middle's quays): the blocks' green, was pink (owner 2026-12-13)
    fence: { heightM: 5, insetM: 14, color: 0x1d1528, topColor: 0x2a2040, neon: { style: "frame", color: 0x0b4a28, frameM: 2.5, liftM: 0.3 } },
  },
  // a quarter: neon towers (as the night city's, skyline) on square lots along every block's edge,
  // the inner lots left bare (owner 2026-12-12: these over the ready-made models; no green). lotM: one lot's side;
  // fill: the share of the lot a tower takes; thinShare: up to that much less on a side; marginM off
  // the plinth's edge. A block's zone by its distance from the board's middle (0 middle .. 1 corner;
  // the first zone with d <= upTo): its towers' height h [low, high] metres. seed: the same maze, the same towers
  quarter: { kind: "towers", seed: 11, lotM: 54, fill: 0.72, thinShare: 0.25, marginM: 2,
             zones: [{ upTo: 0.3, h: [70, 150] }, { upTo: 0.65, h: [40, 95] }, { upTo: 1, h: [22, 55] }] },
  // the dark glass under and round the maze: opacity 1 solid .. 0 gone; the neon city (skyline) shows
  // through it (owner 2026-12-12: "the neon background should show under the maze")
  ground: { color: 0x05060f, opacity: 0.45, marginCells: 3 },
  // each open cell: a road (roadColor; null: none) with a canal down the middle, canalShare of the
  // cell wide; over 1 the canal reaches under the plinths, so the whole street is water, no kerbs.
  // canalColor null: no canal, the glass ground (ground) shows the neon city below (owner 2026-12-12)
  street: { roadColor: null, canalColor: null, canalShare: 1.4, liftM: 0.2, canalLiftM: 0.1 },
  dot: { radiusM: 4, heightM: 4, color: 0xffe9a8, glow: 0.8 },
  // pulse (as the 2D canvas): the size swings by ± share, sin(simMs / periodMs)
  energizer: { radiusM: 9, heightM: 9, color: 0xfff3c4, glow: 1.2, pulse: { share: 0.25, periodMs: 120 } },
  // the boat: look.glow: how much it shines by itself (lights only the boat, nothing around it),
  // metalnessScale: less metal, so it is not dark
  // a soft pool of neon light on the ground under every hero and ghost (glow-pool.js; owner
  // 2026-12-12): radiusCells wide, its colour (a ghost's own, the heroes' hero) times power, liftM up
  glowPool: { radiusCells: 1.2, power: 1.3, liftM: 0.4, hero: 0xffd23f },
  hero: { hoverM: 40, lengthM: 60,   // owner 2026-12-13: 15% smaller (was 70); the trail's nozzles and the aura with it
          look: { glow: 0.12, metalnessScale: 0.2, shade: 0.8 }, markerColor: 0xffd23f, yawOffsetDeg: 180,   // the .glb bow points to -X; shade: its colour times this (owner 2026-12-12: darker)
          // the boat in its player's colour (hero-paint.js; owner 2026-12-22), by the model's material names: the hull
          // the colour times value, the stripes off-white; fade: how light by height on the hull, bottom under
          // the share from, top over the share to (more than 1: lighter than the colour); the engines hang under the hull, so they have a fade of
          // their own, over their own height: else all of them is the hull's dark bottom
          paint: { parts: { body: { value: 0.6 }, stripe: { color: 0xe7e4dd },
                            engine: { value: 0.6, fade: { bottom: 0.5, top: 1.75, from: 0.1, to: 0.8 } } },
                   fade: { bottom: 0.08, top: 1.75, from: 0.35, to: 0.85 } },
          // how it flies (flight.js): the heading on a spring (stiffness, damping: 2×√stiffness or more: no
          // sway at a turn's end — a sway looked like a crash; lower: more sway); it leans bankPerRate rad per rad/s of turn (at most maxBankDeg) and
          // slides out of the turn slipPerRate m per rad/s (at most maxSlipM: the drift), both easing in
          // at settle per second; it bobs bobM up and down every bobPeriodS
          flight: { stiffness: 150, damping: 25, bankPerRate: 0.08, maxBankDeg: 18, slipPerRate: 1, maxSlipM: 5,
                    settle: 7, bobM: 2.5, bobPeriodS: 2.6, maxStepS: 0.05 },
          // the boat chases the ring, the hero's own place (boat-chase.js): a spring perS per second that
          // also matches the ring's speed (on a straight run right over it, a corner cut in an arc); a
          // move over snapCells (portal, respawn) is not flown; under minSpeed cells/s the nose keeps the
          // hero's heading; a long frame is cut to maxStepS
          chase: { perS: 9, snapCells: 1.5, minSpeed: 0.8, maxStepS: 0.05 },
          boatUrl: "media/city/models/vehicles/own-hero-main.glb",   // our own (Sculta), nose to -X
          // the boat comes as 43 parts of 7 materials, and none moves against another: drawn as one mesh per
          // material, whole (static-batch.js; no squares of ground and no size limit for one small model)
          batch: { tileM: Infinity, maxTriangles: Infinity },
          // engines: the engines that tilt as it flies and turns (engine-aim.js, engine-rig.js), flames: its jets as
          // light (hero-flames.js); null: a boat that has none (the pod has both: city-looks.js)
          engines: null, flames: null,
          // as the 2D canvas: a jump lifts the boat up to jumpLiftM at its middle; a shield blinks between
          // these see-throughs (every 64 ms); my hero, down: lies hoverM over the water, rolled, dim
          jumpLiftM: 60, shieldAlpha: [0.5, 0.2], down: { hoverM: 6, rollDeg: 35, alpha: 0.45 },
          // owner 2026-12-18: the boat's shadow, a soft disc on the water under it (as the ghosts', ghost-shadow.js):
          // the sun's shadow map is drawn only when the city changes, so nothing that moves casts into it
          shadow: { radiusCells: 0.35, liftM: 0.1, opacity: 0.5, color: 0x0a1020 } },
  // glow: how much a ghost shines by itself; eyes: sizes and places as shares of its radius
  // (frightened and eaten looks: the 2D theme's, ghosts.js)
  // model: the ghost drawn as a vehicle (ghosts.js; a ball until it loads): lengthM its size, offDeg turns
  // its nose (the big eye, +Z in the model) to where it goes; accent: the model's orange-yellow parts
  // (palette-math.js accentShare) that take each ghost's colour — HSV saturation over sat, brightness
  // over minV, hue hueFrom..hueTo degrees, each edge eased over soft; glow: how much they shine by themselves
  // the shadow on the water is the ghost's own place (the 2D point): radiusCells, liftM over the 2D sheet,
  // opacity at its middle, color; the model flies after it as the boat does (chase: boat-chase.js, flight: flight.js)
  ghost: { radiusM: 15, hoverM: 36, colors: [0xff4d4d, 0xff9be0, 0x4de1ff, 0xffb347], glow: 0.25,
           eyes: { eyeShare: 0.3, pupilShare: 0.15, aheadShare: 0.78, upShare: 0.25, apartShare: 0.4 },
           model: { url: "media/city/models/vehicles/veh-ghost3.glb", lengthM: 70, offDeg: 90,
                    accent: { sat: 0.35, minV: 0.25, hueFrom: 12, hueTo: 65, soft: 0.15 }, glow: 4, shade: 0.2, metal: 0.1, glowOwn: true,
                    neon: { rings: [], strips: { degs: [15, 60, 120, 165], from: 0.08, to: 0.9, steps: 24 }, tubeM: 0.8, liftM: 0.6, sliceShare: 0.02, sides: 48, smooth: 4, tubeSides: 6, bright: 2 } },   // owner 2026-12-13: a bit dimmer (glow 5, bright 2.5 before)
                    // shade: the model's colour times this; metal: its metalness times this; glowOwn: it glows in the
                    // ghost's own colour (owner 2026-12-13: ghost3 is grey and metal, dark on the night map)
                    // neon: glowing lines on it in its colour (neon-trim.js; owner 2026-12-13): strips along it (degs: 0 one
                    // side, 180 the other), rings round it at shares of its length; tubeM thick, liftM off the hull, the hull's cut sliceShare of the length thick, smooth: legs and antennae not followed; bright: the colour times this; null: none
           eatenFadeS: 0.25,                  // eaten: the model fades out where it was hit this fast, then only the eyes fly home
           shadow: { radiusCells: 0.45, liftM: 0.1, opacity: 0.55, color: 0x0a1020 },
           chase: { perS: 8, snapCells: 1.5, minSpeed: 0.8, maxStepS: 0.05 },
           flight: { stiffness: 150, damping: 25, bankPerRate: 0.1, maxBankDeg: 22, slipPerRate: 1, maxSlipM: 5,
                     settle: 7, bobM: 3, bobPeriodS: 2.2, maxStepS: 0.05 } },
  // the effects (render-three-city/fx/): blast: a bomb's or a downed boat's fire, smoke and sparks
  // (fx-blast.js); shock: the electric shockwave of a blast, an eaten ghost, a landing (fx-shock.js);
  // trail: behind a boat on a speed boost (fx-trail.js). Metres, seconds, 0xRRGGBB.
  fx: {
    // blast (fx-blast.js): per kind a flash (kit.flash: colour, intensity, rangeM, seconds, upM over the
    // blast) and layers drawn in order (smoke first, so the fire glows over it). A layer: type cloud (points, fx-blast-cloud.js) | streaks (spark
    // lines, fx-blast-streaks.js); at centre | cells (the flame cross: cross.speedMps how fast the fire
    // runs out, a spot per cell and one fillM before it, maxCells kept) | fall (a wreck's drop: fall.gravity, spots every stepSec, driftMps x/z);
    // liftM (start that high), then Burst's options (fx-kit.js: count, tex, additive, life, speed, dir, up, radius, drag, gravity,
    // size, colors over life, alpha, spin, delay) and fadeIn (share of life), shade (per-puff brightness),
    // floor (stops on the street). Additive layers glow (hot core, sparks); the rest have real colour and
    // darkness so the fire is not washed to white on the bright scene. Keep each kind under ~600 particles.
    blast: {
      bomb: {
        flash: { color: 0xffc888, intensity: 6e4, rangeM: 320, seconds: 0.5, upM: 25 },
        cross: { speedMps: 260, maxCells: 25, fillM: 20 },
        layers: [
          // thick dark smoke rising and billowing over the middle, lit warm at first
          { type: "cloud", at: "centre", count: 90, tex: "smoke", life: [2.6, 3.8], speed: [30, 80], up: 0.6, radius: 20,
            liftM: 14, drag: 1.6, gravity: -8, size: [40, 130], colors: [0x8a5a44, 0x6e6864, 0x8a8682, 0xa8a4a0],
            alpha: [0.6, 0], spin: 0.5, delay: [0.15, 0.6], fadeIn: 0.15, shade: [0.55, 1.1] },
          // lighter smoke left over the cross
          { type: "cloud", at: "cells", count: 52, tex: "smoke", life: [1.6, 2.8], speed: [5, 16], dir: "up", radius: 18,
            liftM: 10, drag: 1, gravity: -6, size: [30, 80], colors: [0x7a5a48, 0x7a7672, 0xa09c98], alpha: [0.45, 0],
            spin: 0.5, delay: [0.2, 0.5], fadeIn: 0.15, shade: [0.6, 1.15] },
          // the fireball: real orange to deep red to soot, normal blending
          { type: "cloud", at: "centre", count: 80, tex: "smoke", life: [0.8, 1.5], speed: [45, 105], up: 0.4, radius: 10,
            drag: 4, gravity: -12, size: [40, 96], colors: [0xfff0b0, 0xffc050, 0xff8a20, 0xff6a14, 0xd8440c, 0x7a3020, 0x5a4440],
            alpha: [0.95, 0], spin: 1.2, fadeIn: 0.04, shade: [0.7, 1.1] },
          // fire running out along the cross: a quick upward puff per cell, later the farther it is
          { type: "cloud", at: "cells", count: 104, tex: "smoke", life: [0.4, 0.85], speed: [10, 35], dir: "up", radius: 20,
            drag: 3, gravity: -14, size: [26, 56], colors: [0xfff0b0, 0xffb040, 0xff7018, 0xc8400c, 0x5a3026],
            alpha: [1, 0], spin: 1.5, delay: [0, 0.1], fadeIn: 0.05, shade: [0.75, 1.1] },
          { type: "cloud", at: "cells", count: 26, tex: "soft", additive: true, life: [0.15, 0.35], speed: [4, 12], dir: "up",
            radius: 8, size: [22, 34], colors: [0xffffff, 0xffb040, 0x401000], alpha: [0.7, 0] },
          // dark debris bits thrown out, tumbling, landing
          { type: "cloud", at: "centre", count: 10, tex: "spark", life: [1.2, 2], speed: [35, 85], up: 1, drag: 0.5,
            gravity: 70, size: [5, 4], colors: [0x1a1412, 0x2a2420], alpha: [1, 0.5], spin: 6, floor: true },
          // the fire's own light inside the cooling ball, so it glows through the soot
          { type: "cloud", at: "centre", count: 20, tex: "soft", additive: true, life: [0.7, 1.1], speed: [15, 40], up: 0.5,
            radius: 10, drag: 3, size: [60, 100], colors: [0xffa040, 0xff6a18, 0x802008, 0x200800], alpha: [0.45, 0] },
          // the white-hot core: glows, swells and is gone in half a second
          { type: "cloud", at: "centre", count: 34, tex: "soft", additive: true, life: [0.25, 0.6], speed: [20, 70], up: 0.5,
            radius: 6, drag: 6, size: [40, 90], colors: [0xffffff, 0xfff2b0, 0xffa040, 0x501000], alpha: [0.7, 0] },
          // glowing embers arcing out and falling
          { type: "cloud", at: "centre", count: 18, tex: "spark", additive: true, life: [0.9, 1.7], speed: [45, 110], up: 0.9,
            drag: 0.7, gravity: 45, size: [6, 2], colors: [0xffffff, 0xffd060, 0xff5a10], alpha: [1, 0.2], floor: true },
          // hot sparks: streaks along their flight
          { type: "streaks", at: "centre", count: 22, life: [0.5, 1.1], speed: [90, 200], up: 0.5, drag: 1.2, gravity: 55,
            tailSec: 0.07, colors: [0xffffff, 0xffc050, 0xff3a08], floor: true },
        ],
      },
      boat: {
        flash: { color: 0xffc888, intensity: 3e4, rangeM: 240, seconds: 0.4, upM: 0 },
        fall: { gravity: 28, spots: 16, stepSec: 0.1, driftMps: [0, 0] },
        layers: [
          // the smoke ball where it blew up
          { type: "cloud", at: "centre", count: 50, tex: "smoke", life: [2, 3.2], speed: [8, 26], up: 0.6, radius: 10, drag: 1.4,
            gravity: -4, size: [36, 110], colors: [0x8a5a44, 0x6e6864, 0x8a8682], alpha: [0.7, 0], spin: 0.5,
            delay: [0.05, 0.3], fadeIn: 0.12, shade: [0.5, 1.15] },
          { type: "cloud", at: "fall", count: 96, tex: "smoke", life: [1.4, 2.6], speed: [3, 10], radius: 5, drag: 1,
            gravity: -4, size: [18, 64], colors: [0x7a5a48, 0x5e5854, 0x8a8682], alpha: [0.7, 0], spin: 0.6,
            delay: [0.02, 0.12], fadeIn: 0.1, shade: [0.55, 1.15] },
          { type: "cloud", at: "centre", count: 60, tex: "smoke", life: [0.6, 1.2], speed: [25, 70], radius: 6, drag: 4,
            gravity: -6, size: [30, 76], colors: [0xfff0b0, 0xffc050, 0xff8a20, 0xd8440c, 0x7a3020, 0x5a4440],
            alpha: [1, 0], spin: 1.2, fadeIn: 0.04, shade: [0.7, 1.1] },
          // the wreck's fall: burning bits then a smoke trail down to the ground
          { type: "cloud", at: "fall", count: 48, tex: "smoke", life: [0.3, 0.6], speed: [3, 10], radius: 4, drag: 2,
            size: [16, 34], colors: [0xfff0b0, 0xff9a2a, 0xc0400c, 0x3a2420], alpha: [1, 0], spin: 1.5, shade: [0.75, 1.1] },
          // more debris: the boat's pieces raining down
          { type: "cloud", at: "centre", count: 20, tex: "spark", life: [1.6, 2.6], speed: [15, 60], up: 0.2, drag: 0.4,
            gravity: 45, size: [6, 4], colors: [0x2a2018, 0x1a1412], alpha: [1, 0.6], spin: 7, floor: true },
          { type: "cloud", at: "centre", count: 24, tex: "soft", additive: true, life: [0.2, 0.4], speed: [15, 50],
            radius: 4, drag: 6, size: [32, 70], colors: [0xffffff, 0xfff2b0, 0xffa040, 0x501000], alpha: [0.9, 0] },
          { type: "cloud", at: "centre", count: 16, tex: "spark", additive: true, life: [0.8, 1.5], speed: [30, 90], up: 0.3,
            drag: 0.8, gravity: 40, size: [5, 2], colors: [0xffffff, 0xffd060, 0xff5a10], alpha: [1, 0.2], floor: true },
          { type: "streaks", at: "centre", count: 16, life: [0.4, 0.9], speed: [70, 160], drag: 1.2, gravity: 50,
            tailSec: 0.07, colors: [0xffffff, 0xffc050, 0xff3a08], floor: true },
        ],
      },
    },
    // the electric shockwave (fx-shock.js), per kind. lifeS: how long it lasts; waitS: a wait before
    // it starts. rings: maxM widest radius, growS to get there (ease: how hard it slows), lifeS/fade
    // (power) how it fades, edgeM the bright edge's width, trailM the glow behind it, noiseM its
    // wobble, glowA the glow's strength, face: turned to the camera (in the air), else flat.
    // bolt: the lightning — maxSeg most segments, arcS how long it crackles, reforkS a new shape
    // this often, blank the chance a re-fork shows nothing (a flicker), flicker its strength, fade
    // (power), growShare how fast star bolts reach full length, widthM/taper the strip width, look
    // core/halo/deep (white core share, halo strength, halo colour × deep), tree the bolt's shape (fx-lightning.js forkTree).
    // arcs: where bolts go (fx-shock-arcs.js). sparks/core: Burst settings. flash: the shared light.
    // "ghost" in a colour: the eaten ghost's own colour.
    shock: {
      bomb: { lifeS: 1.9,
        rings: [{ maxM: 240, growS: 1.0, ease: 3.2, lifeS: 1.6, fade: 1.4, alpha: 1, edgeM: 2.6, trailM: 50, noiseM: 5, glowA: 0.5, liftM: 0.5, edge: 0xf4f9ff, glow: 0x4466ff },
                { maxM: 140, growS: 0.55, ease: 2.5, delayS: 0.06, lifeS: 0.8, fade: 2, alpha: 0.85, edgeM: 1.6, trailM: 18, noiseM: 3, glowA: 0.3, liftM: 0.7, edge: 0xe0f8ff, glow: 0x1fd0ff }],
        bolt: { maxSeg: 900, arcS: 1.3, reforkS: [0.04, 0.08], blank: 0.1, flicker: [0.55, 1], fade: 1.2, growShare: 3, widthM: 7, taper: 0.35,
                look: { core: 0.2, halo: 0.9, deep: 0.75 },
                tree: { levels: 4, jag: 0.2, flat: 0.5, forks: 1.2, forkLen: [0.25, 0.5], forkTurn: 0.8, depth: 1, thin: 0.55, dim: 0.75 } },
        arcs: { ring: { n: 10, minR: 15, spanM: [30, 70], band: [0.93, 1.03], liftM: 1.5, colors: [0x3d5cff, 0x8a4dff, 0x14c8ff] },
                jump: { n: 4, minR: 30, reachM: [20, 60], heightM: [15, 60], turn: 0.5, liftM: 1.5, colors: [0x3d5cff, 0x8a4dff] },
                streets: { aheadM: 10, chance: 0.85, liftM: 2, colors: [0x14c8ff, 0x3d5cff] } },
        sparks: { count: 150, lifeS: [0.25, 0.55], speed: [20, 70], up: 0.6, gravity: 70, drag: 2.5, size: [6, 1], windowS: 1.2,
                  additive: true, colors: [0xffffff, 0x9fd8ff, 0x4466ff] },
        flash: { color: 0x8fb0ff, power: 9000, rangeM: 500, seconds: 0.4, upM: 25 } },
      ghost: { lifeS: 1.2,
        rings: [{ face: true, maxM: 70, growS: 0.4, ease: 3, lifeS: 0.8, fade: 1.5, alpha: 1, edgeM: 2.6, trailM: 26, noiseM: 3, glowA: 1, edge: 0xffffff, glow: "ghost" },
                { maxM: 120, growS: 0.55, ease: 3, delayS: 0.05, lifeS: 0.9, fade: 2, alpha: 0.9, edgeM: 1.8, trailM: 18, noiseM: 3, glowA: 0.45, edge: 0xffffff, glow: "ghost" }],
        bolt: { maxSeg: 700, arcS: 0.9, reforkS: [0.04, 0.07], blank: 0.08, flicker: [0.6, 1], fade: 1.2, growShare: 4, widthM: 7, taper: 0.3,
                look: { core: 0.2, halo: 0.9, deep: 0.75 },
                tree: { levels: 4, jag: 0.25, flat: 0, forks: 1.5, forkLen: [0.25, 0.5], forkTurn: 0.8, depth: 2, thin: 0.55, dim: 0.75 } },
        arcs: { star: { n: 11, lenM: [40, 90], tall: 1.4, minGrow: 0.35, colors: ["ghost", "ghost", 0x7a4dff] } },
        core: { count: 6, life: [0.2, 0.4], speed: [0, 4], size: [22, 50], alpha: [1, 0], colors: [0xffffff, "ghost"] },
        sparks: { count: 110, lifeS: [0.2, 0.5], speed: [20, 65], up: 0, gravity: 40, drag: 2.5, size: [5, 1], windowS: 0.8,
                  additive: true, colors: [0xffffff, "ghost"] },
        flash: { color: "ghost", power: 7000, rangeM: 320, seconds: 0.35, upM: 0 } },
      boat: { lifeS: 0.9,
        rings: [{ face: true, maxM: 60, growS: 0.3, ease: 3, lifeS: 0.55, fade: 1.5, alpha: 1, edgeM: 1.6, trailM: 16, noiseM: 2, glowA: 0.8, edge: 0xfff4e0, glow: 0xff7a1f }],
        bolt: { maxSeg: 400, arcS: 0.6, reforkS: [0.035, 0.06], blank: 0.08, flicker: [0.6, 1], fade: 1.2, growShare: 4, widthM: 5, taper: 0.3,
                look: { core: 0.2, halo: 0.9, deep: 0.75 },
                tree: { levels: 3, jag: 0.28, flat: 0, forks: 1.2, forkLen: [0.25, 0.5], forkTurn: 0.8, depth: 1, thin: 0.55, dim: 0.75 } },
        arcs: { star: { n: 8, lenM: [30, 60], tall: 1, minGrow: 0.4, colors: [0xff7a1f, 0x14c8ff] } },
        sparks: { count: 50, lifeS: [0.2, 0.4], speed: [15, 45], up: 0, gravity: 50, drag: 2.5, size: [5, 1], windowS: 0.5,
                  additive: true, colors: [0xffffff, 0xffa040, 0x14c8ff] } },
      // waitS: the 3D jump flies 16 frames (the theme's art.jumpFrames, ~0.27 s) before the boat lands
      land: { lifeS: 0.8, waitS: 0.3,
        rings: [{ maxM: 50, growS: 0.5, ease: 2.5, lifeS: 0.75, fade: 1.6, alpha: 0.9, edgeM: 1.6, trailM: 14, noiseM: 1, glowA: 0.4, liftM: 0.4, edge: 0xffffff, glow: 0x6fd0ff }],
        sparks: { count: 24, lifeS: [0.25, 0.5], speed: [15, 35], radiusM: 10, up: 0.8, gravity: 60, drag: 2, size: [4, 1], windowS: 0.08,
                  additive: true, colors: [0xffffff, 0x9fe4ff] } },
    },
    // the speed trail on a boost (fx/fx-trail.js), metres and seconds
    trail: { sternM: 28, dropM: 3, engineM: 7.5,       // the nozzles: behind the boat's middle, lower, out to each side
             historyS: 0.7, stepM: 4, points: 110,     // ribbon length (seconds of flight); a point every stepM; ring size (room for the boost length)
             widthM: [3.5, 10], flareShare: 0.2, taper: 0.6,   // half width at the nozzle / widest (by flareShare of the length); tail taper
             colors: { hot: 0xfff8e8, mid: 0x14d8ff, cold: 0x4433ff }, midAt: 0.14,   // white-hot -> cyan (at midAt) -> electric blue
             core: 0.28, bodyAlpha: 0.9, fall: 1.1, occlude: 0.75,   // core width (share of half width); body alpha; fade power; how much it hides the city
             minMps: 25,                               // shown while the boat flies at least this fast (owner 2026-12-12: always when moving)
             fadeInS: 0.12, fadeOutS: 0.5,             // show / go when the boat starts / stops
             // the size, as shares of the numbers here: calm = just moving, boost = on a speed boost or power
             // (owner 2026-12-12: the boost shows as a bigger trail); rampS: the change from one to the other
             size: { rampS: 0.35, calm: { width: 0.7, length: 0.75, sparks: 0.5, streaks: 0.4 },
                     boost: { width: 1.35, length: 1.6, sparks: 1.6, streaks: 1.6 } },
             pulse: [0.35, 30, 22],                   // bright bands down the plasma: amount, bands, speed
             glow: { sizeM: 20, alpha: 0.95, flicker: 0.3, outS: 0.1 },   // the nozzle glow: size, alpha, flicker share, gone this fast after the boost
             sparks: { count: 70, perS: 70, lifeS: [0.25, 0.55], sizeM: [8, 2], alpha: 0.9,   // plasma sparks shed into the wake
                       speed: [8, 35], keep: 0.3, drag: 2.5, jitterM: 3 },   // random kick m/s, share of the boat's speed kept, slowing, spread
             streaks: { count: 20, perS: 26, lifeS: 0.26, lengthS: 0.14, widthM: 1.4, alpha: 0.9, t: 0.12,   // speed lines (t: their colour on the ramp)
                        sideM: [14, 30], upM: [-10, 16], alongM: [-30, 45] } },
    // the electric aura round a hero while its power lasts (fx/fx-aura.js; owner 2026-12-12), metres
    // and seconds: static creeping over an egg round the hull (shellM: half length, height, width;
    // upM over the boat's middle) and leaping off it (fx-aura-arcs.js), and a ring pulsing out every
    // everyS (pulse: as a shock ring). bolt: as the shock's (fx-shock.js). fadeIn/OutS: show / go.
    aura: { fadeInS: 0.15, fadeOutS: 0.4, upM: 6, shellM: [41, 20, 29],
            bolt: { maxSeg: 600, reforkS: [0.045, 0.09], blank: 0.1, flicker: [0.6, 1], widthM: 5.5, taper: 0.4,
                    look: { core: 0.12, halo: 0.45, deep: 0.6 },   // owner 2026-12-13: dimmer (was core 0.25, halo 0.9, deep 0.75)
                    tree: { levels: 3, jag: 0.3, flat: 0, forks: 0.8, forkLen: [0.2, 0.45], forkTurn: 0.8, depth: 1, thin: 0.55, dim: 0.7 } },
            arcs: { crawl: { n: 8, height: [-0.2, 0.95], spanRad: [0.5, 1.3], climb: 0.6, colors: [0x14d8ff, 0x3d5cff, 0x8a4dff, 0xbfefff] },
                    reach: { n: 3, height: [-0.1, 0.8], outM: [22, 48], liftM: [0, 14], colors: [0x14d8ff, 0x8a4dff] } },
            pulse: { everyS: 0.7, growS: 0.45, lifeS: 0.6, fade: 1.6, maxM: 62, alpha: 0.8,
                     edgeM: 1.8, trailM: 18, noiseM: 3, glowA: 0.55, edge: 0xffffff, glow: 0x14c8ff } },   // where they appear around the boat's middle
  },
  // the sheet of the 2D drawings over the streets (ground-decal.js): pxPerCell its sharpness, liftM over
  // the ground, redrawn every everyMs; ringCells: the player's colour ring under a boat (cells), ringW its width (2D px)
  decal: { pxPerCell: 48, liftM: 0.6, everyMs: 33, anisotropy: 8, ringCells: 0.62, ringW: 3,
           ringPxPerUnit: 4, ringLiftM: 0.2 },   // the boat rings (hero-rings.js): sharpness, just over the sheet
  // what stands up on the streets (props/): the towers' flags, the bombs, and a beacon (rings running out
  // from fromM to toM metres every periodS, a beam of light heightM tall) under every pile to pick up,
  // under a flag still to take, under a bomb (red, faster as its fuse burns: bomb.hz from .. to) and on
  // the mission's goal. The beam glows from its foot and fades upward (fadePow) and at its sides (edgePow)
  props: {
    flag: { poleM: 95, poleR: 1.6, poleColor: 0xd8dde8, knobR: 3.2, wM: 48, hM: 32, segments: 12,
            wave: { ampM: 5, hz: 0.9, waves: 1.2 } },
    bomb: { radiusM: 11, color: 0x1a1d26, glowColor: 0xff3b2f, swell: 0.18, glowAlpha: 0.5, shellM: 3,
            fuseM: 9, sparkR: 2.6, sparkColor: 0xffd36b, hz: [1.2, 4] },
    pile: { color: 0xffd23f, scale: 1.1 },
    beacon: { rings: 2, fromM: 6, toM: 32, widthM: 5, periodS: 1.4, ringAlpha: 0.9, liftM: 1,
              beam: { radiusM: 8, foot: 1, heightM: 170, alpha: 1, low: 0.65, breatheS: 1.4, fadePow: 1.3, edgePow: 1.2 } },
    parcel: { color: 0x3dffb0, scale: 1.3 },   // the beacon on a mission package to pick up
    goal: { scale: 1.3 },   // the beacon on my delivery's spot (or the door to leave by), in the guide's colour
  },
  // the interface layer (hud-layer.js): emblems and P labels this high over a boat
  // guideUpM: the delivery ring's height, on the ship as drawn, apart from its ground circle (owner 2026-12-14)
  hud: { labelUpM: 34, guideUpM: 48, minimapScale: 1.8, minimapAlpha: 0.82, uiBaseWidthPx: 460 },   // minimapAlpha: 1 solid .. 0 unseen
  // the cameras (camera-rig.js): follow — behind my boat, turning with it, looking aheadM past it;
  // On a screen narrower than wideAspect (a phone held upright) follow stands farther, by
  // wideAspect / aspect, at most maxScale times, so as much width of the city shows (owner
  // 2026-12-12: "on mobile the camera is too close"; 2027-01-01: a little
  // farther still, 2.1 -> 2.45, to see more of the map).
  // north — north up (desktop), following the boat; zoomed all the way out: the whole maze, inside
  // marginShare of the edges (corners topM high counted). The fog (light.fog) starts and ends that
  // much farther as the camera stands beyond follow.distanceM, so a far camera still sees the city.
  // look — the desktop camera control (owner 2026-12-12: "larger, even past the frame"): it starts
  // startM away; the wheel zooms by wheelStep a notch (exp), no nearer than minM, out to the whole
  // maze; a drag moves the view, which glides back to the boat (backPerS) holdMs after the last drag
  camera: { fovDeg: 40, followLerp: 6, nearM: 5, farM: 20000,
            follow: { tiltDeg: 52, distanceM: 560, aheadM: 90, turnLerp: 7, wideAspect: 1.6, maxScale: 2.45 },
            north: { tiltDeg: 60, marginShare: 0.03, topM: 30 },
            look: { startM: 900, minM: 300, wheelStep: 0.12, holdMs: 4000, backPerS: 2 } },
  // the night city round the maze (skyline*.js; owner 2026-12-12: "a background like this", a neon
  // city at night). A grid of blocks blockM wide, streetM streets, from clearM to bandM off the
  // water; splitShare of the block sides cut in two, emptyShare of the lots left empty, gapM between
  // towers; height nearH by the maze rising (rise) to farH far out. Dark glass (body), windows
  // widthM × floorM, lit share lit (cool/warm, a few in the neon), neon lines edgeM wide on the
  // corners, the roof rim and bandShare of the floor bands, neonPower strong. The ground: dark,
  // baseM: just under the glass.
  // around: the towers round the maze on or off (owner 2026-12-12: off, no background in the neon version)
  skyline: { around: false, seed: 7, blockM: 130, streetM: 44, clearM: 40, bandM: 4200, splitShare: 0.55, emptyShare: 0.12, gapM: 10,
             nearH: [40, 120], farH: [180, 620], rise: 0.7, baseM: -0.5,
             body: 0x0a1230, tint: 0.03, neon: [0xff2bd6, 0xff3d8a, 0x19d3ff, 0x3a7bff, 0xb44dff], neonPower: 0.7, edgeM: 1.4, bandShare: 0.25,
             // tint: how much of a tower's neon colours its walls (owner 2026-12-12: a light colour; 2026-12-13: darker, walls and windows)
             roof: { insetM: 6, panelM: 9, lit: 0.3, color: 0x0d1226, innerGlow: 0.2, panelGlow: 0.15, rimGlow: 0.45 },  // the roof's inner line, lit panels, edge line (owner 2026-12-12: darker)
             // windows (owner 2026-12-12: more lit, bigger): frame [side, floor] share of a window's cell left dark, power its glow
             // (owner 2026-12-12: less noise) one tone a tower, neonMix of the way to its neon, windows dimmer by up to spread
             windows: { widthM: 8, floorM: 9, lit: 0.2, frame: [0.1, 0.16], power: 0.35, neonMix: 0.3, spread: 0.3, cool: 0x7fd8ff, warm: 0xffc8a0 },
             ground: 0x04050c },
  // the maze's glowing streets (maze-streets.js; owner 2026-12-12: the background's streets, in the
  // maze): a line down each corridor's middle (where the heroes walk; owner 2026-12-12: one thicker, not two), laneShare of a cell off it each side (0: one line), lineM its sharp core, a glow glowM
  // soft at glow strength; color (cyan; the plinths' rims pink) times power; liftM over the glass ground
  mazeStreets: { laneShare: 0, lineM: 3, glowM: 3, glow: 0.5, color: 0x19c8ff, power: 0.45, liftM: 0.3 },
  // a warm low sun (long shadows), a lavender sky and a peach bounce from the ground, a cool blue
  // fill from the other side so the shaded walls stay coloured, not black; the far city fades
  // into the night (fog: starts nearM, full farM; owner 2026-12-12: no pink, a night city round it). ACES tone mapping keeps the pastels from burning
  light: { sky: 0xd8c8ff, groundBounce: 0xffb89a, hemi: 1.15, sun: 2.4, sunColor: 0xffd2a6,
           sunDir: [-0.6, 0.75, 0.35], fill: { color: 0x8fd3ff, power: 0.7, dir: [0.6, 0.45, -0.5] },
           background: 0x060818, fog: { nearM: 2200, farM: 9000 }, exposure: 1.05,
           shadowMapPx: 4096, shadowBias: -0.0004 },
});
