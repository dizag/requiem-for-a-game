<p align="center">
  <img src="media/start/poster.webp" alt="The game's poster, split along a diagonal: above, a driver in a neon cockpit with police ships over a night city; below, a biker in round goggles riding past a cathedral by day" width="520">
</p>

<h1 align="center">Requiem for a Game</h1>

<p align="center">
  <b>Take a city one maze at a time, then hold it against everyone else.</b><br>
  <sub>A multiplayer maze-conquest game for the browser. Original game, free to play, in active development.</sub>
</p>

<p align="center">
  <img alt="Status: work in progress" src="https://img.shields.io/badge/status-work%20in%20progress-ff4fd8?style=for-the-badge">
  <img alt="Plays in the browser" src="https://img.shields.io/badge/plays%20in-the%20browser-35e0ff?style=for-the-badge">
  <img alt="Multiplayer: one shared world" src="https://img.shields.io/badge/multiplayer-one%20shared%20world-8a5cff?style=for-the-badge">
  <br>
  <img alt="Three.js" src="https://img.shields.io/badge/3D-Three.js-black?style=flat-square&logo=threedotjs">
  <img alt="Node.js" src="https://img.shields.io/badge/server-Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white">
  <img alt="Firebase" src="https://img.shields.io/badge/accounts-Firebase-FFCA28?style=flat-square&logo=firebase&logoColor=black">
  <img alt="Docker" src="https://img.shields.io/badge/runs%20with-Docker-2496ED?style=flat-square&logo=docker&logoColor=white">
  <img alt="License: ISC" src="https://img.shields.io/badge/license-ISC-lightgrey?style=flat-square">
</p>

<p align="center">
  <a href="https://play.zagwww.eu"><img alt="Play now at play.zagwww.eu" src="https://img.shields.io/badge/%E2%96%B6%20play%20now-play.zagwww.eu-ff4fd8?style=for-the-badge"></a>
  <br>
  <b><a href="https://play.zagwww.eu">Play now at play.zagwww.eu</a></b>
</p>

<p align="center">
  <a href="#play-online">Play online</a> ·
  <a href="#how-to-play">How to play</a> ·
  <a href="#the-world-map">World map</a> ·
  <a href="#conquest-and-siege">Conquest</a> ·
  <a href="#your-guards">Guards</a> ·
  <a href="#points-shop-market-and-deliveries">Market</a> ·
  <a href="#clans">Clans</a> ·
  <a href="#whats-next">What's next</a> ·
  <a href="#run-it-locally">Run it locally</a> ·
  <a href="ARCHITECTURE.md">For engineers</a>
</p>

---

## The pitch

Every maze is one square on a shared world map. A free maze has flags on its
towers. **Hold every flag and the maze is yours.** Then the real game begins:
you command its guards, lay bait for ambushes, set the toll for anyone passing
through, and set its tempo. Then you look at the next square. Other players
are looking at yours.

<p align="center">
  <img src="media/readme/gameplay.gif" alt="Gameplay in the day city: the ship takes a corner flag near the Statue of Liberty while guard ships with flashing police lights chase it" width="720">
  <br>
  <sub>Real gameplay in the day city, captured in the browser. <a href="media/readme/gameplay.mp4">Watch it as MP4</a>.</sub>
</p>

## Your ship

<p align="center">
  <a href="https://dizag.github.io/requiem-for-a-game/showcase/ship/"><img src="media/readme/ship.webp" alt="The player's ship turning round: a yellow open boat under a glass dome, its driver inside with a gamepad and a curved screen, and four engines with blue jets" width="820"></a>
  <br>
  <b><a href="https://dizag.github.io/requiem-for-a-game/showcase/ship/">Turn it yourself in 3D</a></b>
  <br>
  <sub>Drag it round, change its colour and tilt its engines. It is the same model that flies in the game.</sub>
</p>

## In the game now

Everything on this page is playable in the current build. Plans live in
[What's next](#whats-next).

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="media/readme/streets.jpg" alt="The ship at a corner flag of the day city, beside the Statue of Liberty and St Basil's Cathedral">
      <h3>Eat, run, take the towers</h3>
      The flags stand in the very corners of the maze. Eat dots for score on
      the way. Energizers give a few seconds of power to turn the hunt around. The more of the maze is eaten, the faster everyone moves.
    </td>
    <td width="50%" valign="top">
      <img src="media/readme/guardians.jpg" alt="A guard ship right behind the player's ship, near St Basil's Cathedral">
      <h3>Guards that work for someone</h3>
      In a maze someone owns, the guards follow that player's orders:
      <b>POSITION</b>, <b>PATROL</b> or <b>AMBUSH</b>, with bait from the pack.
      They fly with red and blue police lights.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="media/readme/beam.jpg" alt="Beams of yellow light over items lying in the streets, beside the player's ship and the start portal">
      <h3>Loot in the streets</h3>
      A new artifact drops every 45 seconds: <b>Bombs</b>, <b>Shield</b>,
      <b>Speed boots</b>, <b>Dash</b>, <b>Jump</b> or <b>Extra life</b>. It goes
      into your pack, up to nine slots.
    </td>
    <td width="50%" valign="top">
      <img src="media/readme/city.jpg" alt="The day city from above: the start portal in the middle, world landmarks on the blocks and guard ships in the streets">
      <h3>A day city and a night city</h3>
      The maze is a live 3D city. By day it has parks, trees, houses and
      <a href="#the-look">landmarks from around the world</a>; by night the
      walls become neon towers over glowing streets.
    </td>
  </tr>
</table>

## Play online

The game is live at **<https://play.zagwww.eu>**. Open it in a browser on a
computer or a phone: there is nothing to install, and it is free. The game is a
work in progress, so the world may be reset now and then. The first visit
downloads the 3D city once; after that, your browser keeps it and later visits
start faster.

The city comes in two looks: a day city and a night city. You can switch
between them in the settings. See [The look](#the-look).

## How to play

The game runs in the browser on a computer or a phone. On a computer you can
switch between **DESKTOP VIEW** and **MOBILE VIEW**. A phone always uses the
mobile view.

| | Desktop view | Mobile view |
|---|---|---|
| **Steer** | Arrow keys or **W A S D** move you north, west, south or east. The whole maze stays in view. At a wall the game says *WALL — PRESS AN ARROW*. | **◐ TURN LEFT** and **TURN RIGHT ◑**, or the left and right keys. A quick double tap turns you back. |
| **Start a run** | **Space** | The start button |
| **Use an item** | **Space** | **★ USE** |
| **Next item in the pack** | **E**, or **1**–**9** for a slot | Tap the pack |
| **Open the event log** | **L** | The log button |
| **Jump to the maze under attack** | **F** (ALERT) | **ALERT (F)** |
| **Close a window** | **Esc** | The window's own button |

The world map and the command panel stay open beside the game in both views.
Every key can be rebound in **Settings** (the gear button), with two keys per
action. Keys work by their place on the keyboard, so non-Latin layouts work
too.

<p align="center">
  <img src="media/readme/phone.jpg" alt="The game on a phone: the 3D day city above, TURN LEFT, the item button and TURN RIGHT below, then the world map" width="300">
  &nbsp;&nbsp;&nbsp;
  <img src="media/readme/menu.jpg" alt="The start menu beside the poster: display name, PLAY, live numbers of players and mazes, MOBILE VIEW, Log in" width="480">
  <br>
  <sub>Left: a phone in the mobile view. Right: the start menu. PLAY puts you in your own maze on the world map.</sub>
</p>

## The world map

<img align="right" src="media/readme/world-map.jpg" alt="The world map panel: coloured squares with maze numbers and owner tags, the market stall, and a ring around the square you are in" width="300">

- **One shared world.** The mazes are squares on one map that grows in a
  spiral. Each maze has portals on its four sides into its neighbours, and
  a start portal in the centre, where you fly out.
- **Fog.** Squares you have not seen are only outlines.
- **You are here.** Your square pings, and the map re-centres when you move.
- **On every square:** its maze number, its owner's colour and sign, and its
  tempo if it is not 100%. Your own squares have a frame. A square under
  attack pulses red.
- **Your colours.** Each player keeps one colour and a sign, such as a crown
  or a feather. It shows on every square you own.
- **The market square** carries a market stall sign.
- **Deliveries.** The square your package goes to is marked with a star.

<br clear="right">

## Conquest and siege

- **Take a free maze.** You go in alone. A maze is yours when you hold all its
  flags. If the attempt fails, the game says *ATTEMPT FAILED* and you retry
  after a few seconds. When you win, the game says *THE MAZE IS YOURS*.
- **Portals open after your first maze.** Until you own a maze, the doors stay
  shut.
- **At a foreign portal** you see the owner's record (transit fee, attacks
  defended, mazes held, tempo) and choose **ATTACK** or **TRANSIT**. Transit
  costs the owner's fee (**PAY** or **BACK**). The owner sees *"{name} is
  passing through your maze"*.
- **Siege.** An owned maze holds up to 8 heroes. An attacker enters with a
  3-second shield. A flag taken by an attacker goes back to the owner after
  30 seconds. The maze changes hands only when one living attacker holds
  every flag at once. When the attackers are gone, the maze is restored.
- **The owner is warned.** *YOUR MAZE IS UNDER ATTACK* appears with the
  number of attackers, and an alert bar offers **MAP**, **ALERT (F)** and
  **WATCH**.
- **Owner controls.** Set the **Transit fee** (10–100 points) and the
  **Maze tempo** (80–150%). A tempo change starts after a 5-second countdown,
  so nobody is caught out.

## Your guards

The command panel is always open. It commands the maze you are in, or any
maze you own: pick it on the world map, and the panel says *Commanding: maze
N*. **ALERT (F)** jumps the panel to the maze attacked last.

- **Pick guards:** one of the four, or **ALL** (which then becomes
  **DESELECT ALL**).
- **Give an order:** **POSITION**, **PATROL** or **AMBUSH**, then *tap the
  plan*. The plan is a small map of the maze with icons for the owner, the
  ones in transit and the attackers. Flags show in their holder's colour.
- **Bait.** Put one item from your pack on the floor. Ambush guards spring
  on the hero who comes for it. **CLEAR** takes the bait back.

## Points, shop, market and deliveries

- **Points** are the money of the game. You earn them from deliveries and
  transit fees.
- **Shop.** It sells two things: a **Bomb** pack (50 points) and a
  **Rescue** (200 points), which spares you from one death.
- **Bombs.** A bomb burns for 3 seconds and blasts 3 cells. A guard it
  hits turns into eyes and goes home.
- **Market.** One square on the map is a market. There you can:
  - **SWAP** one artifact for another, for a fee;
  - buy or take **Deliveries**, or **SELL MY PACKAGE**;
  - **Send a courier** with artifacts to another maze, for a reward you set;
  - leave by **Exits** north, east, south or west, or go **TO MY MAZE**.
- **Deliveries.** New packages appear over time. Carry one to its square
  before its time runs out, and *follow the glowing door*. The farther it
  goes, the more it pays.

## Clans

The **CLANS** button opens the clan page in a new tab, signed in as you.

- **Found a clan** with a tag of 2–4 letters and up to 8 members, each with a
  rank.
- **Join.** Browse **All clans**, then ask to join or accept an **Invite**.
  Each clan sets its own terms **To join**: an **Entry fee**, a
  recommendation from a member, delivered packages, or a trial of packages to
  members' mazes.
- **The vault.** Put points in or take them out. A share of every member's
  transit fees goes there on its own. Ordinary members file an **Ask**, and
  the leaders approve it. There is a shared store for artifacts too.
- **Clan chat** and a log of **What happened**, plus **My clan history**.
- **In the game.** Clanmates pass through each other's mazes for free and
  cannot attack each other. On the world map, members' squares carry a frame
  in the clan's colour.

## Sound, settings and accounts

- **Music.** A blues soundtrack, plus a danger riff and a riff for the event
  log. Each has its own volume in **Settings**, alongside the game sounds and
  the command and delivery sounds.
- **Event log.** It records when you took or lost a maze, when your maze was
  attacked, flags, deliveries and deaths.
- **Accounts.** Continue with Google, use email and a password, or just
  **Play here** as a guest. **Your record** counts games, wins, deaths,
  conquests, defended attacks and transit fees. A guest who signs up keeps
  their clan.
- **Loading.** Everything the game needs comes before you play, so nothing
  stops it later. Under the poster, a list shows each part and landmark with
  its size.
- **Admin page** (`/admin.html`), for the server owner. It shows the whole
  world map without fog, every room live (click one to watch it), the maps,
  and the game numbers.

## The look

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="media/readme/play-day.jpg" alt="The day city: the start portal, a fortress on a green hill, houses, trees and the player's ship">
      <b>Day city</b> (the default). Parks, trees and houses, with world
      landmarks between them and one beside each corner flag.
    </td>
    <td width="50%" valign="top">
      <img src="media/readme/play-night.jpg" alt="The night city: neon towers and glowing streets around the player's ship">
      <b>Night city</b>. Neon towers and a skyline over glowing streets. Pick
      it in the settings, or add <code>?look=neon-city</code> to the address.
      Phones get a lighter version of both.
    </td>
  </tr>
</table>

**Landmarks in the day city:** Eiffel Tower, Leaning Tower of Pisa, Statue of
Liberty, Colosseum, St Basil's Cathedral, Big Ben, Christ the Redeemer, Taj
Mahal, Hohensalzburg Fortress, Great Sphinx and pyramid, Pyramid of the Sun,
Brandenburg Gate, St Alexander Nevsky Cathedral and Sacré-Cœur.

## What's next

None of this is in the game yet. Each line names where it comes from.

**Next up**

- [ ] Admin: reset the whole world (*old README TODO; waiting for approval*)
- [ ] Admin: change the game numbers from the page; today it only shows them (*old README TODO*)
- [ ] Finish the UI review: move the last texts into the language files (*old README TODO*)

**Planned**

- [ ] Clans: hand control of your guards to clanmates, from viewer to co-owner (*design-clans.md, "waiting" column; GDD:270-276*)
- [ ] Clans: sieges led by a clan (*design-clans.md*)
- [ ] Pacts between clans (*design-clans.md; GDD:200-228*)
- [ ] Smarter guards: alert and link modifiers, and if/then orders (*old README TODO; design-gdd-vs-code.md*)
- [ ] A wait after a failed attack before the next one; today there is none (*design-gdd-vs-code.md, "attackCool = 0"*)
- [ ] A market in the style of HoMM3, starting with artifacts and their stats (*old README TODO*)
- [ ] Cargo and trade between squares (*old README TODO; design-gdd-vs-code.md "Cargo"*)
- [ ] Toll types and timers (*design-economy.md; GDD:172-196*)

**Later (vision)**

- [ ] Moving mazes and maze styles (*old README TODO; GDD:97-114*)
- [ ] Bombs with a remote detonator (*design-gdd-vs-code.md; GDD:118-146*)
- [ ] Diplomacy: escrow and lending guards (*old README TODO; GDD:200-228*)
- [ ] Game modes: declared war, capture the flag, king of the hill, free for all (*old README TODO; GDD:232-259*)
- [ ] Features revealed step by step as you play (*design-gdd-vs-code.md; GDD:322*)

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
- **City building kits** (the `buildings` look): [Kenney](https://www.kenney.nl)
  City Kits (Commercial, Suburban, Industrial, Modular), CC0. The license
  files are in `media/city/kenney/`.
- **Landmark models** (the `buildings` look): made for this project with
  TRELLIS image-to-3D.
- **Hero ship:** made for this project.
- **Server:** Node.js with [`ws`](https://github.com/websockets/ws) and
  `firebase-admin`.

<p align="center"><sub>Requiem for a Game is an original game, made by one developer. Screenshots and the clip are real captures from the current build; the poster is artwork.</sub></p>
