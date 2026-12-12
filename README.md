<p align="center">
  <img src="media/readme/hero.jpg" alt="A small ship in a neon city at night, ringed by four ghost ships, with beams of light over items in the streets" width="100%">
</p>

<h1 align="center">Requiem for a Game</h1>

<p align="center">
  <b>Take a city one maze at a time, then hold it against everyone else.</b><br>
  <sub>A multiplayer maze-conquest game for the browser. Original game, free to play, in active development.</sub>
</p>

<p align="center">
  <img alt="Status: work in progress" src="https://img.shields.io/badge/status-work%20in%20progress-ff4fd8?style=for-the-badge">
  <img alt="Plays in the browser" src="https://img.shields.io/badge/plays%20in-the%20browser-35e0ff?style=for-the-badge">
  <img alt="Multiplayer: up to 16 per maze" src="https://img.shields.io/badge/multiplayer-up%20to%2016%20per%20maze-8a5cff?style=for-the-badge">
  <br>
  <img alt="Three.js" src="https://img.shields.io/badge/3D-Three.js-black?style=flat-square&logo=threedotjs">
  <img alt="Node.js" src="https://img.shields.io/badge/server-Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Firebase" src="https://img.shields.io/badge/accounts-Firebase-FFCA28?style=flat-square&logo=firebase&logoColor=black">
  <img alt="Docker" src="https://img.shields.io/badge/runs%20with-Docker-2496ED?style=flat-square&logo=docker&logoColor=white">
  <img alt="License: ISC" src="https://img.shields.io/badge/license-ISC-lightgrey?style=flat-square">
</p>

<p align="center">
  <a href="#how-to-play">How to play</a> ·
  <a href="#the-world-map-and-conquest">Conquest</a> ·
  <a href="#ghosts-and-ambushes">Ghosts</a> ·
  <a href="#market-missions-and-artifacts">Market</a> ·
  <a href="#roadmap">Roadmap</a> ·
  <a href="#run-it-locally">Run it locally</a> ·
  <a href="ARCHITECTURE.md">For engineers</a>
</p>

---

## The pitch

The city is dark. Its streets are a maze, lit by neon and guarded by ghost
ships. You fly one small ship and you have **two buttons**.

Every maze is one square on a shared world map. A free maze has flags in its
corners. **Take every flag in one run without a ghost touching you, and the
maze is yours.** Then the real game begins. You command its ghosts, set their
ambushes, charge a toll to anyone passing through, and look at the next
square on the map. Other players are looking at yours.

<p align="center">
  <img src="media/readme/gameplay.gif" alt="Gameplay: the ship races through the neon streets, eating dots, while ghost ships close in" width="720">
  <br>
  <sub>Real gameplay, captured in the browser. <a href="media/readme/gameplay.mp4">Watch it as MP4</a>.</sub>
</p>

## In the game now

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="media/readme/streets.jpg" alt="The ship with an electric aura flying down a neon street towards a corner flag">
      <h3>Two buttons, a whole city</h3>
      Turn left, turn right. Two quick taps the same way and you turn around.
      It is easy to learn, and with ghosts on your tail it never stops being tense.
    </td>
    <td width="50%" valign="top">
      <img src="media/readme/ghosts.jpg" alt="Four ghost ships closing in on the player's ship near a flag">
      <h3>Ghosts that work for someone</h3>
      In a maze someone owns, the ghosts follow that player's orders. They
      patrol, guard, hunt, or lie in ambush beside a piece of bait.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="media/readme/beam.jpg" alt="A tall beam of yellow light over a shield item in the street, beside the player's ship">
      <h3>Loot you can see from across town</h3>
      Artifacts drop into the streets under beams of light. Shields, speed
      boots, bombs, a dash, a jump and extra lives are all worth a detour.
    </td>
    <td width="50%" valign="top">
      <img src="media/readme/city.jpg" alt="Close-up of glowing neon towers lining the maze streets">
      <h3>A neon city, not a grid</h3>
      The walls of the maze are city blocks. The corridors are lit streets.
      It all renders live in 3D in your browser.
    </td>
  </tr>
</table>

## How to play

You can play on a desktop or a phone. The game has two views, and you pick
one in the menu.

| | Desktop view | Mobile view |
|---|---|---|
| **Steer** | Arrow keys turn you to that compass direction. The camera always faces north. | **TURN LEFT** / **TURN RIGHT** buttons, or the arrow keys, or **A** / **D**. The camera rides behind your ship. |
| **Turn around** | Press the opposite arrow | Two quick taps in the same direction |
| **Start a maze** | **Space** | The start button |
| **Next item in your pack** | **E** | Tap the pack |
| **World map** | **M** | Panel under the controls |
| **Command your ghosts** | **C** | The command panel |
| **Jump to the maze under attack** | **F** (ALERT) | The ALERT button |
| **Event log** | **L** | The log bar |
| **Menu / exit** | **Esc** | EXIT GAME |

Eat dots for points. Grab an energizer for a few seconds of power and turn the
hunt around. The emptier the maze, the faster everyone moves. In a maze you
are trying to conquer there is **no mercy**: one ghost touch ends the attempt,
even with power, and you try again a few seconds later.

<p align="center">
  <img src="media/readme/phone.jpg" alt="The game on a phone: 3D neon city above, TURN LEFT and TURN RIGHT buttons below" width="300">
  &nbsp;&nbsp;&nbsp;
  <img src="media/readme/menu.jpg" alt="The game menu: player ID, display name, ENTER, Shop, Close menu" width="360">
  <br>
  <sub>On a phone: the camera rides behind your ship. Right: the menu, where ENTER puts you in your own maze on the world map.</sub>
</p>

## The world map and conquest

<img align="right" src="media/readme/world-map.png" alt="The world map panel: your own square in the middle, the market square to the east, unexplored squares around" width="300">

- **One shared world.** The mazes are squares on a single map, laid out in a
  spiral and linked by **portals on all four sides**. Fog hides the squares
  you have not seen yet.
- **Three kinds of maze.** A *classic* maze is won by eating every dot. A
  *conquest* maze is a free square to take. An *owned* maze has a master.
- **Flags.** You win a free maze by holding all of its flags at once. A flag
  you drop goes back after a while.
- **Siege.** Other players can attack your maze. It changes hands only when
  the attacker holds every flag. A newcomer gets a short shield.
- **Your colours.** Each player has a lasting colour and a sign: a crown,
  feather, bow, horns, heart, leaf, moon or antenna. It shows over your ship
  and on every square you own.
- **Transit and tolls.** At a foreign portal you choose **ATTACK**,
  **TRANSIT** or **PAY**. Owners set their own transit fee.
- **Maze tempo.** An owner can speed their maze up or slow it down, between
  80% and 150%, with a countdown so nobody is caught out.
- **Remote command.** You can run the ghosts of any maze you own without
  leaving the game. Squares under attack get a red frame.

<br clear="right">

## Ghosts and ambushes

Ghosts are the defence of every maze. In a maze you own, they are yours to
command.

- **Orders:** **GUARD**, **POSITION**, **PATROL**, **HUNT** and **AMBUSH**,
  with **Stealth** and **Rush** modifiers. Pick a group of ghosts (or ALL),
  then tap the plan.
- **Ambush with bait.** Put an item from your pack on the floor. Ghosts spring
  on any foreign ship that comes for it.
- **More ghosts** join as more players come in and as the maze is eaten.

## Market, missions and artifacts

- **Wallet.** Points you earn in the mazes are your money.
- **Shop.** Buy bombs and a rescue.
- **Market square.** A square on the world map where you swap items for a
  fee, sell a package and send couriers.
- **Missions.** Carry a package from one square to another before the
  deadline. Follow the glowing door, and the farther it is, the bigger the pay.
- **Artifacts.** These spawn in the streets or come from the shop: **bombs**,
  **shield**, **speed boots**, **dash**, **jump** and **extra life**. Your ship
  has hit points and a pack to carry them in.

## The look: a 3D neon city

The game has two renderers. The 3D city is the main look, and the 2D view is a lighter option (`?render=city` turns the city on).

<table>
  <tr>
    <td width="62%" valign="top">
      <img src="media/readme/hero.jpg" alt="Wide view of the 3D neon city">
      <b>3D city.</b> Neon towers, glowing streets, beams over loot and
      animated ship models. While it loads you see "the city's buildings"
      arrive, with landmark models (a cathedral, a basilica, a city gate, a
      brick block) waiting in the wings.
    </td>
    <td width="38%" valign="top">
      <img src="media/readme/view-2d.jpg" alt="The same maze drawn in the lighter 2D view">
      <b>2D view.</b> The same maze, the same rules, drawn flat. It is light
      and fast, and works on modest hardware.
    </td>
  </tr>
</table>

## Multiplayer

- **Up to 16 players** share one maze in real time over the network.
- **Clans.** Found a clan with a 2–4 letter tag and up to 8 members, with
  ranks, a shared vault, invites, applications and clan chat.
- **Accounts.** Sign in, or just play as a guest. Your progress is saved.
- **Admin page** (`/admin.html`) for the server owner. It shows the whole
  world map without fog, and a click on any square opens that maze live.

## Roadmap

These are **not in the game yet**. They come from the design document and may
still change.

- [ ] **Moving mazes:** inner walls that shift over time
- [ ] **Smarter ghosts:** BAIT, ALERT and LINK modifiers, and simple if/then orders
- [ ] **Maze styles:** defensive, commercial, trap and chaos layouts
- [ ] **Bomb chain reactions**
- [ ] **Cargo and trade:** goods between squares, and profit from price gaps
- [ ] **A fuller market**, built around artifacts and their stats
- [ ] **Toll rules:** allow lists and block lists
- [ ] **Diplomacy:** pacts, escrow and lending ghosts to allies
- [ ] **War and game modes:** free for all, capture the flag, siege, king of the hill
- [ ] **Admin tools:** change the game numbers from the admin page

The full vision is in [game_design_document.md](game_design_document.md) (in Bulgarian).

## Run it locally

You need **Docker**. From the project folder:

```bash
sh deploy/dev-up.sh
```

Then open <http://127.0.0.1:8787>. The script also prints an address for other
devices on your home network, so you can play from a phone.

The dev setup uses the Firebase emulators, so sign-up works offline and needs
no real Firebase project or secret. For the details, and for production, see
[docs/server.md](docs/server.md).

**Tests.** The unit tests live in `test-b0/`. Run one file at a time with
Node 24:

```bash
node --test test-b0/emblems.test.mjs
```

**For engineers:** the design, the modules and how the pieces fit together are
described in [ARCHITECTURE.md](ARCHITECTURE.md).

## Credits and licenses

- **Game code:** ISC license (see `package.json`).
- **3D engine:** [Three.js](https://threejs.org), MIT license.
- **City building kits:** [Kenney](https://www.kenney.nl) City Kits
  (Commercial, Suburban, Industrial, Modular), CC0. The license files are in
  `docs/research/city-maze/assets/kenney/`.
- **Landmark models:** made for this project with TRELLIS image-to-3D.
- **Hero ship:** made for this project.
- **Server:** Node.js with [`ws`](https://github.com/websockets/ws) and
  `firebase-admin`.

<p align="center"><sub>Requiem for a Game is an original game, made by one developer. Screenshots and the clip are real captures from the current build.</sub></p>
