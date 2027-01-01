// assets-pixelnight/theme.js — the "Pixel night" look (B0 T13), the Assets
// port for the 2D canvas. Every colour pac-render.js drew with lives here,
// the player/ghost palettes from sim.js included, so the renderer holds no
// colour of its own and another manifest swaps the whole look.
// Pixel checks: no colour here may enter r(50..100), g>190, b>235 (the
// window the gates count player 2's cyan in) — the values are the old ones.

// the players' signs (emblem below), one list for the hero and the map
const EMBLEM = Object.freeze({
  kinds: Object.freeze(["crown", "feather", "bow", "horns", "heart", "leaf", "moon", "antenna"]),
  fill: "#f4f7ff", rim: "rgba(2,6,18,.9)",
  size: 15, lift: 27,   // over a hero: its height and its centre's rise, px
});

// the players' colours: an owned maze's 8 seats, and a player's own colour
// by its home square (worldmap.owners below)
const PLAYERS = Object.freeze(["#ffd94a", "#4ad9ff", "#ff5ad9", "#7dff5a", "#ffd9c0", "#5affc8",
                               "#ff8a3d", "#b48cff"]);
const PIXEL_NIGHT = {
  bg: { fill: "#0b1826", waiting: "#04070f",
        // the poster behind the waiting words: the sideways cut, how strong the one filling
        // a wide screen behind the whole one is, and the dark foot (shares of the height) the words stand on
        poster: { focusX: 0.62, behind: 0.22, footFrom: 0.62, footIn: "rgba(4,7,15,0)", footFull: 0.5, footOut: "rgba(4,7,15,.85)", textAt: 0.86 },
        vignetteIn: "rgba(14,26,58,0)", vignetteOut: "rgba(1,2,8,.9)" },
  wall: { shade: "rgba(0,0,0,.5)", body: "#2d5476", plate: "rgba(0,0,0,.16)",
          seam: "rgba(2,6,12,.62)", rim: "rgba(150,214,246,.30)",
          mini: "rgba(74,140,186,.55)" },
  dot: { fill: "#ffd94a", glow: "rgba(255,214,110,.85)" },
  energizer: { halo: "rgba(120,240,255,.18)", core: "#fff2b0" },
  // flag: a tower's pennant in fractions of a cell (pole top, offset and foot,
  // pennant width and height, the pole's and the dark edge's widths in px),
  // shared by the towers plugin and the siege towers (owner 2026-11-23: the
  // flags must be seen, also in the owner's own colour next to its ring)
  tower: { halo: "rgba(120,240,255,.18)", core: "#fff2b0", neutral: "#8b93a3",
           base: "rgba(2,6,18,.75)", edge: "rgba(2,6,18,.9)",
           flag: { pole: 1.2, poleX: 0.3, foot: 0.2, w: 0.8, h: 0.55, poleW: 3, edgeW: 2 } },
  hero: { power: "#fff2b0", glow: "rgba(255,214,110,.9)", rim: "rgba(255,240,180,.35)",
          dead: "rgba(155,165,185,.8)", marker: "rgba(120,240,255,.55)",
          mini: "#ffd94a" },
  // the admin page's map cards (render-canvas2d/whole.js): the ghost nest's
  // cells, the seats' start cells, the cells that start with an energizer,
  // the portal cells (terrain PORTAL)
  mark: { house: "rgba(255,59,48,.28)", start: "rgba(255,217,74,.85)",
          energ: "rgba(255,242,176,.75)", portal: "#c06bff" },
  // the whole-map hero labels' font: perCell px per cell pixel, kept
  // between minPx and maxPx (screen pixels)
  label: { perCell: 1.1, minPx: 6, maxPx: 11 },
  ghost: { frightA: "#3d5cff", frightB: "#e8eeff", rim: "rgba(2,6,18,.9)",
           eye: "#fff", pupil: "#081018", mini: "#ff4040" },
  palette: {
    player: ["#ffd94a", "#4ad9ff", "#ff5ad9", "#7dff5a", "#ffd9c0", "#5affc8"],
    // an owned maze's 8 seats (siege): player's 6, then two more
    seat: PLAYERS,
    ghost: ["#ff3b30", "#2f6bff", "#bf4d84", "#00b3c8", "#ff9d2e", "#d0d8e8"],
    // the command panel's small plan: the ring round a hero of my side /
    // of another side (command-plan.js heroMark)
    ours: "#5aff7d", foreign: "#ff4040",
    // the plan's bait: the radar ring round it and the bait's own dot
    radar: "rgba(255,160,60,.8)", bait: "#ffa03c",
  },
  // the page's world map (render-canvas2d/world-map.js): my squares, an
  // owner's squares by its ownerIdx (owners, round), a nobody's square, the
  // fog outline of an unknown neighbour, the dot on the square I am in, the
  // star on the square my carried package goes to (goal, the guide's colour)
  // owners: a player's colour by its home square's tint (worldmap/tint.js);
  // owner 2026-12-05: one colour per player everywhere, so it is the same
  // list as palette.seat (the hero, its tower flags, its squares)
  // owner 2026-12-08: each player's sign over its hero and on its map
  // squares (render-canvas2d/emblems.js draws them by name; the index is
  // worldmap/tint.js emblemOf): a light body, a dark rim, on any colour
  emblem: EMBLEM,
  worldmap: { mine: "#ffd94a", empty: "#3a4658", market: "#b8742e" /* Market T3: bronze, unlike any player neon */,
              marketSign: { awning: "#f4ecd8", stripe: "#d8453a", rim: "rgba(2,6,18,.9)", counter: "#6b4423", coin: "#ffd94a", coinMark: "#6b4423", coinSign: "$", frame: "#ffb347" } /* owner 2026-12-09: the stall on the market square */, fog: "rgba(150,214,246,.45)",
              here: "#ffffff", hereRim: "rgba(2,6,18,.9)" /* owner 2026-12-09: the here dot's dark rim */, owners: PLAYERS, unknown: "#8b93a3" /* owner 2026-12-09: an owned square of nobody known */, goal: "#ffb02e",
              goalPulse: { from: 0.5, to: 1.15, w: 2, rings: 2 } /* owner 2026-12-14: the destination pulses; parts of the square */,
              // remote command: the red pulsing frame of a maze under attack and
              // the clear white frame of the one the command panel watches
              attack: "#ff3b30", viewing: "#ffffff", emblem: EMBLEM,
              // owner 2026-12-08: the frame round my own squares, a light
              // line with a dark one inside, readable on any owner colour
              own: "#fff2b0", ownRim: "rgba(2,6,18,.9)",
              // owner 2026-12-08: the maze number in a square's top-right corner
              number: "#ffffff", numberRim: "rgba(2,6,18,.85)" },
  // economy Task 15: a mission package (plugins/mission/view.js draws it in
  // code, as the bomb boxes are): its box, the tape cross, the rim
  parcel: { body: "#d9a05b", tape: "#7a4a1e", rim: "rgba(255,240,180,.6)" },
  // the delivery guide (owner 2026-12-06, render-canvas2d/guide.js): the
  // door to leave by glows (door, a disc glow cells in radius, its rim
  // rimW px) with a package box (box cells a side) on it, pulsing between
  // low and full every pulseMs; an arrow (size px) gap px from my hero
  // points at it
  guide: { door: "#ffb02e", arrow: "#ffb02e", rim: "rgba(255,240,180,.95)", rimW: 2,
           boxBody: "#d9a05b", boxTape: "#7a4a1e",
           glow: 0.95, box: 0.5, low: 0.35, pulseMs: 600,
           // owner 2026-12-14: the big thin ring round the ship, the arrow on it
           // (guide-ring.js); cells: its radius in maze squares on screen (owner
           // 2026-12-14: "too big" at 74 px, ~1.5 squares), min/max px; px, ms, degrees
           ring: { cells: 1.5, min: 28, max: 90, w: 1.25, alpha: 0.7, glow: 6, ticks: 36, tickLen: 3, majorEvery: 6, majorLen: 7,
                   tickAlpha: 0.55, spinMs: 12000, arcDeg: 40, arcW: 2.5, arrow: 11, lift: 3 } },
  // the portals in the flat look (render-canvas2d/gates.js): radii in cells
  // (centre, edge), inner = the plasma's share of it, arcs in radians; look =
  // each state: fill the plasma's strength, alpha the ring's, turns or still
  gates: { stone: "#4f7ea3", stoneW: 5, sign: "#58b4ff", signW: 2.5, signs: 8, signArc: 0.35,
           plasma: "#2f8dff", inner: 0.85, centreR: 1.3, edgeR: 0.95, turnMs: 3000,
           look: { rest: { fill: 0, alpha: 0.5, turns: false }, active: { fill: 0.55, alpha: 1, turns: true },
                   burst: { fill: 0.95, alpha: 1, turns: true } } },
  // artifacts T11: the artifacts' drawings (artifacts.js DRAW, in the pack
  // HUD and on the floor) and the maze's marks: pile = a floor pile's side
  // in cells, halo = the ring round a hero whose selected slot is a shield
  // that is on (haloR its radius in cells, haloW its line width in px),
  // arc = a jump's arc (arcFrames frames long, arcLift its bulge in cells,
  // arcW its line width in px), jumpFrames = how many frames a hero's hop
  // plays, jumpGrow = how much bigger it is at the top of the hop (0.9: 1.9×)
  art: { bomb: "#1b1b1f", bombRim: "rgba(255,240,180,.45)", fuse: "#ffd94a", spark: "#fff2b0",
         box: "#c8843a", boxTape: "#7a4a1e", boxRim: "rgba(255,240,180,.6)",
         shield: "#9fe8ff", shieldCore: "#2d5476", boots: "#ff8a3d", sole: "#7a4a1e",
         bolt: "#ffd94a", spring: "#cfe0ff", springBase: "#8b93a3",
         heart: "#ff5a7a", heartShine: "#ffd9c0",
         pile: 0.62, halo: "rgba(159,232,255,.55)", haloR: 0.62, haloW: 2,
         arc: "rgba(255,242,176,.85)", arcFrames: 6, arcLift: 0.9, arcW: 3,
         jumpFrames: 16, jumpGrow: 0.9 },
  // the page's notices: how long the delivery window's paid / gone text
  // stays before it closes (ms; src/app/mission/wiring.js)
  notice: { missionMs: 3000 },
  hud: { text: "#cfe0ff", sub: "#9fb0e8", win: "#5dff8f", lose: "#ff5a5a",
         queued: "#7dfcff", wallWarn: "rgba(255,90,90,.95)",
         miniBg: "rgba(3,7,20,.85)", miniRim: "rgba(77,242,255,.4)",
         bannerBg: "rgba(2,5,16,.38)", bannerRim: "rgba(77,242,255,.28)",
         dangerOuter: "255,45,85", dangerInner: "255,60,90",
         font: "ui-monospace,monospace" },
};

function deepFreeze(o){
  if (o && typeof o === "object" && !Object.isFrozen(o)){
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
}

/** @type {import("../../ports/assets.js").LoadAssets} */
function loadAssets(manifest){
  const m = deepFreeze(JSON.parse(JSON.stringify(manifest || PIXEL_NIGHT)));
  return {
    get(name){
      if (!Object.hasOwn(m, name)) throw new Error("assets: unknown asset " + name);
      return m[name];
    },
  };
}

deepFreeze(PIXEL_NIGHT);

export { PIXEL_NIGHT, loadAssets };
