# Modern arcade visual styles (2015–2026): survey for an original look

Date: 2026-11-14. Purpose: pick principles (not art) for a top-down maze-chase + territory/fortress game in a browser canvas, phone portrait 320–420 px wide.

**Method note.** The WebSearch/WebFetch tools were down during this session (model error). The sources were gathered by fetching Wikipedia article text, MDN, the Game Accessibility Guidelines, Lospec and the Okabe–Ito colour page directly. Facts tied to a URL come from those pages. Hex values marked **(derived)** are my own pick to match the style, not values taken from the game. Hex values marked **(published)** are documented palettes. Font picks are free Google Fonts used as stand-ins, not the fonts the games use.

---

## 1. Neon vector / "light on black" (Geometry Wars, Resogun, Nex Machina, Pac-Man CE DX)

- **Traits:** thin bright strokes on a near-black field. Everything gives off light; nothing is textured. Explosions break into many small particles or voxels. Background grids warp or pulse with the action.
  - Pac-Man CE DX: its neon look was modelled on the fluorescent glow of early LCD handhelds, chosen to stand out from other games. A trail of passed sleeping ghosts turns rainbow-coloured, so a combo is drawn as a colour event. https://en.wikipedia.org/wiki/Pac-Man_Championship_Edition_DX
  - Resogun: the team tried several "how retro" looks, including a colourful Minecraft/Parodius-like one, before settling on neon. Some heavy effects were cut to avoid clutter from too many fast objects. Reviewers called the constant stream of voxel debris mesmerising. https://en.wikipedia.org/wiki/Resogun
  - Nex Machina: the studio called its style "cablepunk", a darker take on cyberpunk. It blends meshes into voxel particles (signed distance fields). https://en.wikipedia.org/wiki/Nex_Machina
- **Palette (derived):** bg `#05060F` / `#0A0E1F`; wall stroke `#2E6BFF` with glow `#2E6BFF55`; player `#FFE14D`; enemies `#FF3D6E`, `#3DF2FF`, `#FF9E2C`, `#B46BFF`; pickups `#FFFFFF` / `#FFF6C8`; danger flash `#FF2A2A`.
- **Readability:** the player is the brightest, warmest object. Walls use a cool hue at medium brightness so they frame the play without competing with it. Enemies use saturated hues and each has its own outline shape. Pickups are small white points: brightness signals "collect me". The big risk is too much glow; Resogun's cuts are the cautionary example.
- **HUD:** thin monospace or geometric numerals at the top edge, a multiplier next to the score, and short full-width flash text ("x8", "WAVE 3") that fades fast. Menus are a few glowing words on black.
- **Fonts:** Orbitron, Audiowide, Oxanium, Chakra Petch, Tilt Neon (headlines only).
- **Effects and phone cost:** glow is the costly part. MDN advises avoiding `shadowBlur` whenever possible (https://developer.mozilla.org/en-US/docs/Web/API/Canvas_API/Tutorial/Optimizing_canvas). Cheaper ways to get the same look:
  - pre-render glow sprites, or the whole wall layer with its blur, once to an offscreen canvas;
  - draw particles as tiny rects with `globalCompositeOperation='lighter'`, capped at about 150–300 on phones;
  - use a 2–4 px screen shake only on big events.

## 2. Maze-chase remakes in general (Pac-Man CE DX, Pac-Man 99)

- **Traits:** keep the classic grammar (dots, maze, four chasers, power pill) and modernise around it. Speed ramps up, combos and trails are shown as visual escalation, and skins are swappable.
  - Pac-Man 99 sells alternate themes that reskin the whole board in the style of other old arcade games, which shows that the maze grammar survives any reskin. https://en.wikipedia.org/wiki/Pac-Man_99
- **Lesson for us:** the shapes carry the gameplay: corridor, dot, big dot, round eater, wavy-bottom chaser. The palette and finish can be our own. Make the look **themeable from day one**, with colour tokens in one table, so "fortress", "night" and "classic" skins are cheap to add.
- **Multiplayer HUD idea (general convention in battle-royale arcade games):** small opponent thumbnails or bars at the sides, with a big central board.

## 3. Light-and-particle "synesthesia" (Tetris Effect style)

- **Traits:** the core pieces stay plain and readable, while the background, particles and light pulse to the music and to player actions. Reviewers praised how the visuals and soundtrack work together. A later mode deliberately uses a simplified classic look for competitive play, which is a useful idea: a "clean" mode for PvP. https://en.wikipedia.org/wiki/Tetris_Effect
- **Palette:** a different one per stage. Derived example: "deep sea" bg `#031B2E`, accent `#1FD1C9`, particle `#9AF7FF`; "ember" bg `#1A0805`, accent `#FF7A1A`, particle `#FFD27A`.
- **For us:** effects live **behind** the maze, never on top of it. Stage, mood or ownership changes swap the background tint and the particle colour.
- **Phone cost:** high if done literally. Use a precomputed gradient plus 50–100 slow particles at 30 Hz on a separate background canvas (MDN recommends layered canvases for static, game and UI layers).

## 4. Flat minimal / limited palette (Mini Metro, Mini Motorways, Downwell)

- **Mini Metro:** bold colours and simple geometry modelled on modern transit maps, with straight lines. It was praised for an intuitive interface and good touch controls on mobile, and nominated for Excellence in Visual Art at IGF 2016. https://en.wikipedia.org/wiki/Mini_Metro_(video_game)
- **Mini Motorways:** colour-matching gameplay (red house to red building) with a colourblind mode that reviewers singled out. https://en.wikipedia.org/wiki/Mini_Motorways
- **Downwell:** four colours by default: black background, white outlines, red reserved for gems, enemies and important items, blue for water. Extra palettes are unlockable. https://en.wikipedia.org/wiki/Downwell_(video_game)
- **Palettes (derived):**
  - Mini-Metro-like light map: bg `#F4F1EA`, walls `#2B2B2B`, team colours `#E4572E` `#1F77B4` `#F2B134` `#2CA58D` `#8E5EA2`.
  - Downwell-like 3-colour dark: `#000000`, `#FFFFFF`, accent `#FF2E3A`.
- **Readability:** one reserved accent colour means "important/danger"; everything else is neutral. This gives the strongest phone readability of all the styles here and scales well to a **map of many mazes**: territory fills in flat team colours, like transit lines.
- **HUD:** almost none. Numbers sit in a corner, round icon buttons, and a clock or week ring is the only timer.
- **Fonts:** Rajdhani, Space Grotesk, Inter, Chakra Petch (all clean geometric sans).
- **Cost:** very cheap: flat fills, no blur, crisp at any DPR. Make sure the canvas is sized to devicePixelRatio and uses integer coordinates (MDN).

## 5. Pixel-art neo-retro (Celeste, Enter the Gungeon, fantasy-console palettes)

- **Traits:** low-res sprites with strong silhouettes, modern lighting and particles layered on top.
  - Celeste's team chose pixel art because it conveys gameplay information clearly, and critics called the result vibrant and memorable. https://en.wikipedia.org/wiki/Celeste_(video_game)
  - Enter the Gungeon is the dense bullet-hell version of the style; its sequel moves to 3D. https://en.wikipedia.org/wiki/Enter_the_Gungeon
- **Palette:** a fixed 16-colour set keeps the look coherent. PICO-8 **(published)**: `#000000 #1D2B53 #7E2553 #008751 #AB5236 #5F574F #C2C3C7 #FFF1E8 #FF004D #FFA300 #FFEC27 #00E436 #29ADFF #83769C #FF77A8 #FFCCAA` (https://lospec.com/palette-list/pico-8). Lospec has many free palettes to pick an original set from.
- **Readability:** a dark outline around every actor; enemies and player each get their own value band; pickups flicker.
- **Fonts:** Press Start 2P (headlines, small sizes look heavy), Silkscreen, Pixelify Sans, VT323 (numbers).
- **Cost:** cheap. Draw at low resolution, then scale up with `imageSmoothingEnabled=false` and integer scale. On 320–420 px phones, though, a 28-column maze leaves only about 11–14 px per tile, so the pixel art must be designed for that size.

## 6. RTS-lite / territory readability (Kingdom Rush, io-games)

- **Kingdom Rush:** a detailed, cartoony, lighthearted art style that reviewers praised; towers and upgrades are its visual focus. https://en.wikipedia.org/wiki/Kingdom_Rush
  - Principles (derived from the genre): towers are big, chunky landmarks with a clear silhouette per type and level; paths are lighter than the ground; enemies are small and move along the paths; the upgrade UI is a radial menu around the tapped tower.
- **io territory games (paper.io / territorial.io type, general observation):**
  - owned land is a flat, slightly desaturated team colour, while the player's live trail is the full-saturation version of the same colour;
  - borders are a 1–2 px darker outline;
  - the leaderboard sits top-right as a list with % of the map owned.
- **Palette (derived) for ownership:** neutral land `#1C2333`; team fills at about 35% opacity over it; team strokes at 100%. Teams come from the Okabe–Ito set below.
- **For us:** the 4 corner energizers as "towers" should be the largest non-player objects, with a health/charge ring around each (a ring reads better than a bar at 12 px). Enemy-owned and own territory differ by colour **and** pattern (own: solid; enemy: diagonal hatch).

## 7. Mobile arcade HUD conventions (cross-style)

- Portrait: score and lives across the top strip (about 32–40 px); the play area is centred; the bottom 20–25% stays clear for the thumb (swipe zone or virtual stick); pause sits top-right and is at least 44 px.
- Power meters: a ring around the player or a thin bar under the top strip, never a large panel. Timers: a ring that drains clockwise.
- Win/fail overlays: dim the board to about 60% black, show one large word plus one primary button and one secondary text link. Keep the board visible underneath.
- Number legibility: use tabular or monospace digits so the score does not jitter (e.g. Rajdhani, Chakra Petch, VT323, or `font-variant-numeric: tabular-nums`). MDN also advises avoiding text drawing on the canvas every frame: put the HUD in a DOM or separate canvas layer.
- Screen shake: offer a toggle, since it can trigger motion sensitivity.

## 8. Accessibility

- The Game Accessibility Guidelines say essential information must not rely on a fixed colour alone; add shape, symbol, pattern or text. They also note that some colours, especially red, look darker to colourblind players, and recommend checking with a simulator. https://gameaccessibilityguidelines.com/ensure-no-essential-information-is-conveyed-by-a-colour-alone/
- Okabe–Ito colourblind-safe set **(published)**: `#000000 #E69F00 #56B4E9 #009E73 #F0E442 #0072B2 #D55E00 #CC79A7`. The page also suggests vermilion instead of pure red. https://jfly.uni-koeln.de/color/
- **For us:**
  - give each chaser its own silhouette or eye shape, not just its own colour;
  - frightened state: changed outline plus a blinking pattern, not only blue;
  - teams: colour plus a hatch/dot/stripe pattern plus an emblem letter;
  - keep text and icons at 4.5:1 contrast or better (WCAG) against the board;
  - make palettes swappable like Downwell and Mini Motorways, and include a colourblind preset.

## 9. Fonts quick list (all free on Google Fonts)

| Role | Options |
|---|---|
| Neon / sci-fi titles | Orbitron, Audiowide, Oxanium, Tilt Neon |
| HUD numbers and labels | Rajdhani, Chakra Petch, Space Grotesk |
| Retro | Press Start 2P, Silkscreen, Pixelify Sans, VT323 |
| Friendly / cartoony (Kingdom-Rush-like warmth) | Lilita One, Fredoka, Baloo 2 |

Use at most 2 families. Load only the weights you use, and check that Cyrillic support is present if the UI will be in Bulgarian (from memory, not verified this session: Rajdhani, Orbitron and Chakra Petch lack Cyrillic; Press Start 2P has it). **Check each font on fonts.google.com, filtered by the Cyrillic script, before choosing.**

## 10. Takeaways for our look (proposal input)

1. **Base: neon-on-dark maze (style 1), built cheaply:**
   - walls pre-rendered with glow to an offscreen canvas once per maze;
   - actors as flat shapes with a small baked glow sprite;
   - particles additive and capped.
2. **Strategy layer: flat territory fills (styles 4 and 6):**
   - each player's maze and land in an Okabe–Ito-based team colour with a pattern;
   - towers as big ringed landmarks;
   - the map of mazes as a transit-map-like overview.
3. **Background "mood" layer (style 3):** tinted gradient plus slow particles that react to conquest. Stage colour changes on capture.
4. **HUD:** minimal mobile conventions (style 7), DOM-based, tabular digits, dim-and-one-button win/fail overlays.
5. **Themes as data:** a single colour-token table enables classic, neon, light-map and colourblind skins (lesson from CE DX, Pac-Man 99 and Downwell).
