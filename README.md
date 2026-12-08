# Requiem for a Game

A multiplayer maze-conquest game that runs in the browser.

> Work in progress. The rules, the numbers and the look are still changing.

## The game

Every player is a lone hero in a living world of mazes. The hero is steered
with only two buttons, turn left and turn right. It never moves on the
screen: the maze slides beneath it and turns around it.

Each maze is one square of a shared world map. A free maze is guarded by
ghosts and crowned with flags in its corners. Take every flag in one run,
without a ghost's touch, and the maze is yours. Then you defend it, tune
it, charge passers-by a toll, and reach out for the next square.

The full vision is in [game_design_document.md](game_design_document.md).

## Features

### Moving and playing
- **Two-button control.** Left or right; two quick presses in one direction
  turn you around. Keyboard (arrows or A / D) or touch buttons.
- **A turning maze.** The hero stays in the centre; the maze scrolls and
  rotates around it.
- **Dots, energizers and power.** Dots give points; an energizer gives a
  short power. New energizers appear over time.
- **Hero and ghost speed** grow as the maze is eaten, up to a limit.
- **Multiplayer rooms.** Up to 16 heroes share one maze over the network.

### Conquest
- **Three kinds of maze:** classic (eat all dots), conquest (a free maze to
  take) and owned (a maze with a master).
- **Flags.** A free maze is won by holding all its flags at once. A flag you
  dropped returns after a while.
- **No mercy in conquest.** A ghost's touch ends the attempt even with
  power; after a short wait you try again.
- **Siege.** Other players can attack your maze. It changes hands only when
  the attacker holds every flag. A newcomer gets a short shield.

### Ghosts
- **Two kinds:** patrol, and ambush with a bait. The owner picks a group of
  ghosts (or ALL) in the command panel and taps the plan: a patrol sweeps the
  area round the tap; an ambush puts one backpack item down as bait, and
  ghosts spring on a foreign hero who comes near it.
- **More ghosts** join as more heroes come in and as the maze is eaten.

### The world
- **World map.** Squares laid out in a spiral, linked by portals on all four
  sides. Fog hides what you have not seen.
- **Colours and signs.** Each player has a lasting colour and a small sign
  (crown, feather, bow, horns, heart, leaf, moon, antenna) shown over the
  hero and on every square they own.
- **Transit.** Cross a foreign maze through its portals for a toll the
  owner sets.
- **Remote command.** Command the ghosts of another maze you own without
  leaving the game. Squares under attack get a red frame; the ALERT key (F)
  jumps to the last one attacked.
- **Tempo.** An owner can speed up or slow down their maze.

### Economy
- **Wallet** of points.
- **Shop** with bombs and rescue.
- **Missions:** carry a package from one square to another.
- **Artifacts:** bomb, shield, speed, push, jump and extra life.

### Accounts and admin
- **Sign-in** with an account (Firebase) or play as a guest.
- **Saving** to a file or to Firestore, with backups.
- **Admin page** (`/admin.html`): the whole world map without fog; a click
  on a square opens that maze live, with its data beside it. Read only.

## TODO

### Next small steps
- [x] A frame around my own squares on the world map
- [x] Maze numbers on the world map
- [x] A clear "Commanding: maze N" line in the command panel
- [x] Hide the tempo badge when the speed is normal
- [ ] Admin: reset the whole world (waiting for approval)
- [ ] Admin: change the game numbers from the page, not only see them
- [ ] Finish the leftovers of the UI review (texts into the language file)

### Bigger steps
- [ ] **Isometric 3D city** look with a post-punk ship for the hero
  (Three.js, models from Meshy). Today the look is "Pixel Night".
- [ ] **Market** in the style of Heroes of Might and Magic III, starting
  with artifacts and their stats. Today there is only a fixed shop.
- [ ] **Moving mazes:** a maze's inner walls can shift over time.
- [ ] **Smarter ghosts:** bait is in (partly); alert and link modifiers, and
  simple if-then orders from the owner, are still to do.
- [ ] **Cargo and trade** between squares; price differences to profit from.
- [ ] **Politics:** pacts, clans, lending ghosts to allies.
- [ ] **Game modes:** declared war, capture the flag, king of the hill,
  free for all.

## Running it locally

You need Docker. From the project folder:

```bash
sh deploy/dev-up.sh
```

Then open <http://127.0.0.1:8787>. The script also prints an address for
other devices on your home network.

The dev setup uses the Firebase emulators, so sign-up works offline and no
real Firebase project or secret is needed. Details, and the production
setup, are in [docs/server.md](docs/server.md).

## Tests

Unit tests live in `test-b0/`. Run one file at a time with Node 24:

```bash
node --test test-b0/emblems.test.mjs
```

## Project layout

| Folder / file | What it holds |
|---|---|
| `index.html`, `admin.html` | The game page and the admin page |
| `src/core/` | The game rules and simulation |
| `src/plugins/` | Rule add-ons: ghosts, flags, siege, artifacts, missions, tempo |
| `src/app/` | The page logic: game loop, lobby, world map, admin |
| `src/ports/`, `src/adapters/` | Swappable parts: drawing, input, network, login, look |
| `src/config/` | All the game numbers |
| `src/lang/en/` | All the texts the player sees |
| `mazes/` | The maze maps |
| `net-server.js`, `relay-*.cjs`, `server/` | The relay server that links the players |
| `deploy/` | Docker, nginx and the start scripts |
| `docs/wiki/` | Detailed docs (in Bulgarian) |

The code follows a ports-and-adapters design: the rules know nothing about
drawing, input or the network, so each of those can be replaced (for
example a 3D renderer later).
