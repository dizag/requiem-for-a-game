# Economy: missions, shop and owner fees — design (2026-11-21)

Step after "containers and login" (roadmap). Branch `conquest-a`, local
commits only. Vision source: `~/projects/pacman-scroll-maze/game_design_document.md`
(Economy, Toll, Phases).

## Why
The owner wants a **finished local product** to play through with the kids
on the home network (`sh deploy/dev-up.sh`) before anything goes public.
Points exist today (a wallet with a ledger, transit fees paid to a maze's
owner), but there is nothing to *do* with them and only one way to play.
This step gives the game its second way to play and a reason to earn.

## Two ways to play (owner)
1. **Conquest**: as today, take mazes and hold them.
2. **Missions**: carry a package from one maze to another across the world
   map. On the way, at every portal, the player chooses: **attack** the
   maze (fight for it) or **transit** it (pay its owner and pass in peace),
   knowing, for example, that the owner is strong and paying is wiser.

## Goals
1. **Missions from the game** (owner: missions are bonuses on the map).
   - A mission appears as a **package pickup** inside a maze.
   - Taking it opens a **window that tells the quest**: where to bring it,
     the reward, the time left.
   - **One mission at a time** (owner, 2026-11-21). Taking a second
     package drops the first on the spot. It stays in that maze, free for
     anyone to take.
   - Delivering means carrying the package into the destination maze. The
     reward goes to the wallet.
2. **Carrying across mazes.** The package goes with the player through
   portals, both in transit and in an attack. **You may attack while
   carrying** (owner). If the carrier dies, the package falls where they
   died. Whoever takes it first carries it on, the old carrier included, and
   the reward goes to whoever delivers.
3. **A shop for your own pacman** (owner: points buy things for yourself).
   - **Bought anywhere, at any time, with a button** (owner), including
     mid-game in a maze.
   - First wares: **bombs** (the existing bombs, up to `bombs.max`) and a
     **rescue**. *My call:* a rescue is used up automatically when you die.
     You come back on the spot after the short safe time (`siege.shield`),
     still holding your package.
   - Skates come later.
4. **Owner fees** (vision: Toll).
   - *My call:* a maze owner sets their own transit fee, between 10 and
     1000. Both bounds are config (`transit.feeMin` / `transit.feeMax`,
     whose defaults change to 10 and 1000).
   - The fee goes to the owner, as now.
5. **A portal tells you who you face.** *My call:* the portal window shows
   the owner's fee and their strength: attacks defended, mazes held. It
   comes from the record kept since the login step.

## Non-goals (later)
- **Missions given by players.** Notes for later, three mechanics the owner
  will think over:
  1. *An order with a deposit* (my pick). A player pays the reward up front.
     The game holds it and spawns the package. The deliverer gets it, and if
     the deadline passes, it goes back.
  2. *A package placed by hand.* The giver carries it out themselves and
     drops it where it starts.
  3. *Pay on delivery, no deposit.* Cheaper to give, but nothing
     guarantees the payment.

  Open question: what other kinds of player missions there could be.
- Allowed and banned lists, fee timers, goods of different kinds, the
  market, skates.
- **The server checking earned points.** Today the page reports its own
  score, cut by `wallet.earnMax`. This is planned before the public launch.
  At home it does not matter.

## Anti-goals
- A mission that can never be finished: a destination nobody can reach, or
  a package that is lost forever.
- Points created from nothing by tricks: delivering twice, a refund after a
  delivery, buying with points you no longer have.
- Two computers in one maze that disagree about who holds the package or
  how many bombs someone has. The maze game runs in lockstep: both
  computers simulate the same game, so they must agree on every change.

## Constraints
- **Lockstep core.** Anything the maze game sees must reach every computer
  in the room at the same tick. A change to the core needs the owner's OK.
  This design asks for it (see "Core changes").
- Hexagonal architecture, MVC, dispatch tables, and no HTML in JS. Player
  text is in English through the lang files. Every number is in config
  (`src/config/numbers.js` + `config.json`). Mazes come only from map data.
- The server's wallets stay the one source of a balance. The rule against
  spending the same points twice still holds: every move runs in one turn of
  the relay, as `relay-wallet.cjs` does today.
- Guests can take missions and buy. Their points vanish with the tab, as
  today: one more reason to register.

## Approaches
1. **The server keeps the record. The maze game only knows "package".**
   (**chosen by the owner**)
   - The relay keeps the missions: package, carrier, destination, reward,
     deadline. It also keeps purchases and wallets.
   - The maze game learns three small things: a package pickup on the
     floor, a "carries a package" flag on a hero, and the hero's bomb and
     rescue counts.
   - A purchase charges the wallet and reaches the room as a stamped
     command at one tick, the same path as the owner's XC orders
     (`server/owner/owner-commands.cjs`).
   - **Good:** the core stays small, and missions over many mazes are easy
     because the relay sees the whole map.
2. **The same, but a purchase lands on entering the next maze.**
   - **Good:** no new mid-game command.
   - **Rejected:** the owner wants to buy at any moment.
3. **Everything inside the maze game.**
   - **Rejected:** a maze game sees only its own maze, while a mission spans
     several.

## How it works (the decided parts)

### Mission life
1. **Spawn.**
   - Every `mission.every` the relay may place a package. *My call:* it goes
     in a maze where someone is playing now. A package in an empty maze is
     seen by no one.
   - The destination is 2–4 squares away (`mission.distMin` /
     `mission.distMax`), a square the player who will see it already knows.
     When choosing it, the relay uses the knowledge of any seated player.
   - At most `mission.maxOpen` missions live at once.
2. **On the floor.**
   - The package is a pickup in that room. Every computer in the room sees
     it.
3. **Taken.**
   - The hero that steps on it now carries the package. Its window opens on
     that player's page only, with destination, reward and time left.
   - If the hero already carried a package, that package drops on the same
     cell, or the nearest free one.
4. **Carried through a portal.**
   - The relay moves "carries package P" to the player's seat in the next
     room.
   - If the carrier dies, the package drops on the cell where they died.
5. **Delivered.**
   - The carrier's seat is in the destination maze, alive. *My call:* the
     package counts as delivered on entering. Reaching a cell inside is not
     needed.
   - The relay pays `reward = mission.perSquare × distance` (computed at
     spawn) into the deliverer's wallet with ledger reason `"mission"`. The
     mission ends.
6. **Expired.**
   - At `mission.deadline` after spawn, the mission ends wherever it is: on
     the floor, carried, or in a room that has closed.
   - The package vanishes and nobody is paid.
7. **Lost room.**
   - If a dropped package's room closes, the mission is carried on the map
     and returns to the floor the next time that maze opens.
   - If the deadline passes first, step 6 applies.

### How the relay learns what happened in a maze (my call, after the builder check)
- Today a maze tells the relay only its outcome (`{t:"O"}`,
  `server/rooms/outcomes.cjs`), agreed by every live seat. Pickups and
  deaths never reach the server.
- *My call:* package events (taken, dropped, delivered by entering) use a
  **new agreed report of the same kind**: each live seat sends it, and the
  relay acts once all of them agree.
  - This keeps out double delivery and fake pickups.
  - *Unlike O*, if the seats disagree, the report is dropped instead of
    closing the room. The package stays where the relay last knew it was.
- **Carrier leaves without dying** (*my call*): tab closed, connection
  never resumed, or BACK.
  - The package drops on the cell where they stood once the seat is truly
    gone, i.e. after the resume window.
  - A carrier who resumes still has it.
- **Room closes with a package on the floor** (*my call*):
  - If the room sleeps on a snapshot, the package stays on its cell.
  - If the room is wiped, the package comes back on a random free cell
    the next time that maze opens.

### Shop
- A **Shop** button is on screen in the lobby, on the world map and in a
  maze. It opens a window with the wares, their prices
  (`shop.bombPrice`, `shop.rescuePrice`) and the balance.
- **Buying:**
  - The relay charges the wallet (ledger reason `"shop"`).
  - In a maze, the item reaches the room as a stamped command for that
    seat at one tick, so every computer adds it at the same tick.
  - Outside a maze, the item is kept on the player's profile, and their
    hero starts its next maze with it.
- **Limits:**
  - Bombs cannot go above `bombs.max`.
  - Rescues cannot go above `shop.rescueMax`.
  - A purchase above a limit is refused before any charge.
- **Refunds:** if the command is dropped (the seat left before the stamp),
  the points go back, as a transit fee is refunded today.

### Owner's answers after the builder check (2026-11-21)
1. **Bought items travel with you.**
   - Bombs and rescues **paid for** stay the player's until used, across
     mazes and through portals. They are kept on the profile and given to
     the hero on entering a maze.
   - Leaving a maze, the relay learns how many paid bombs are left through
     the agreed report.
   - Bombs found in a bomb box work as today: they stay in that maze and
     are wiped by `onReset` / `onOwned`.
   - The two stocks are counted together against `bombs.max`. The shop
     refuses a purchase over the limit; the relay knows the paid stock and
     the maze caps the total.
2. **A rescue in a siege cancels the death.**
   - The attacker comes back on the spot under the safe time, and the
     attack goes on.
   - Only a death with no rescue left counts as a failed attempt.
3. **Delivery during an attack counts.**
   - Entering the destination alive delivers, by transit or by attack. The
     fight does not have to be won.
   - A destination is never the carrier's own maze. If the carrier owns the
     destination when they arrive, it does not count.
   - A destination is never the maze where the package appeared.

### Owner fees
- **The owner's own page** (the maze they own, the world map, or their
  profile) has a fee field. The relay clamps it to
  `transit.feeMin`..`transit.feeMax` and saves it on the square (`sq.fee`,
  which already exists).
- A fee change does not touch a join already under way. The relay already
  refuses a join whose fee changed since the portal showed it
  (`refused.fee`), and that rule stays.
- **Owner's answers (2026-11-21, after the build):**
  - A fee is never 0. A square with no fee set pays the default
    `transit.fee` (100).
  - A conquered square does not keep the old owner's fee: when it changes
    hands it goes back to the default (`grid.give`).
  - A maze with no owner has no fee (there is no one to pay), so entering
    it is always a conquest, never a transit.
  - No limit on how often an owner changes the fee.
  - A bought item that cannot be used stays in the kit (no refund of
    points); this replaced "Refunds" above during the build.
  - The public server never trusts a raw player id from the browser
    (`PAC_RAW_IDS=0` in `deploy/compose.prod.yml`).

### Portal window
- It shows, in addition to today's information, the owner's name, the
  owner's fee, the number of attacks they defended, and the number of mazes
  they hold. The last two come from the profile record.

### Core changes (owner's OK needed)
- **A package pickup kind.**
  - It is a new row in `maps.json` pickups / pickupSets. Taking it is
    reported up like other pickups, so the relay learns who took it.
  - It never spawns at random. Only the relay places it, through a stamped
    command.
- **A hero flag "carries"** (no id inside the core; the relay maps the seat
  to the mission). It is set on pickup, cleared by a drop, and makes the
  package appear on death.
- **Commands from the relay**, stamped at a tick: place package at a cell,
  give bombs to a seat, give a rescue to a seat, set or clear "carries" on
  a seat (used on entering through a portal).
- **Rescue.**
  - It is a hero count. On death with a count above 0, the count goes down
    by 1 and the hero returns on the same cell under the `siege.shield`
    safe time.
  - It does not drop the package.

## Numbers (config, starting values for the tests with the kids)
| key | start | meaning |
|---|---|---|
| `mission.every` | 60 s | how often the relay may place a package |
| `mission.maxOpen` | 3 | most missions alive at once |
| `mission.distMin` / `distMax` | 2 / 4 | squares to the destination |
| `mission.perSquare` | 100 | reward per square of distance |
| `mission.deadline` | 10 min | life of a mission |
| `shop.bombPrice` | 50 | one bomb |
| `shop.rescuePrice` | 200 | one rescue |
| `shop.rescueMax` | 1 | rescues held at once |
| `transit.feeMin` / `feeMax` | 10 / 1000 | owner's fee bounds |

## What is left to the builder
- Where the mission store lives: the relay's memory with the store's save
  path, like wallets. The modules follow the SOLID split (`server/mission/…`).
- The exact message names for the windows and the shop, following
  `server/protocol`.
- The package's look in the "Pixel night" view, plus its English label in
  the lang file.
- Tests: unit tests per module. Run one LAN gate (`test-lan4.py`) at the end
  because the core changes.
