# Requiem for a Game

A multiplayer maze-conquest game that runs in the browser.

You steer your hero with just two buttons: turn left and turn right. The hero
stays in place on the screen and the maze scrolls and turns around it. Each
maze is a square on a shared world map. Clear the flags of a free maze
without being caught by a ghost and the square becomes yours. Other players
can then attack it.

> Work in progress. The rules, the numbers and the look are still changing.

## What is in the game now

- **Two-button control.** Turn left or right; two quick presses in one
  direction turn you around. Keyboard (arrows or A / D) or touch buttons.
- **Conquest.** Take all the flags of a free maze in one go. A ghost's touch
  ends the attempt, and after a short wait you try again.
- **Owned mazes.** A won maze is yours: you set its tempo and watch who
  enters it. Others can besiege it.
- **World map.** Every maze is a square in one world grid, linked to its
  neighbours by portals. Each player has a colour and a small sign (crown,
  feather, moon…) shown over their hero and on their squares.
- **Admin page** (`/admin.html`). The whole world map without fog; a click
  on a square opens that maze live, with its data beside it.

The full vision is in [game_design_document.md](game_design_document.md).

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
