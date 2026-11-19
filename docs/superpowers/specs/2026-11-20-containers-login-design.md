# Containers, login and a real database — design (2026-11-20)

Step 3 of the roadmap (after the world map and the SOLID split). Branch
`conquest-a`, local commits only.

## Why
The game opens to **everyone** on the internet. Before more game systems
(economy, 3D) are built on top, it needs a real hosted base:

- players with accounts whose maze and points survive restarts and
  devices;
- a database instead of one JSON file;
- the server on a real address with https.

## Goals
1. **Login with Google, and with email + password.** Email login sends a
   confirmation mail and has "forgot password". Both are provided by
   **Firebase Authentication**.
2. **No-login play stays, as today.** A guest plays without anything. The
   guest's square is freed when they leave, as the world-map spec says.
3. **The server keeps everything about a logged-in player** (owner,
   2026-11-20), across relay restarts, tabs and devices, in a player profile
   in the database:
   - their home square, wallet with its ledger, and known map;
   - **every maze they conquered** (and lost), with when;
   - **their record:** games played, wins, deaths, conquests, sieges
     defended, transits paid and earned;
   - **achievements:** a list in the profile from the start. *My call:* this
     step stores and shows what is earned. Which achievements exist and when
     they are earned are decided in a later step, with the economy.
   - "last seen" (see C4).
4. **A guest who logs in mid-session keeps the square and points they hold
   at that moment** (owner-approved proposal).
5. **The game data lives in Firebase Firestore**, behind the existing
   storage port (`relay-store.cjs`): a new Firestore adapter beside the
   memory and JSON adapters.
6. **Containers.**
   - A production setup started with one command: nginx (https, a free
     auto-renewed certificate) in front of the relay container.
   - It runs on the owner's subdomain of a domain they already own.
   - The first target is the free Oracle VM. Moving to a paid VPS (e.g.
     Hetzner) must be the same one command.
7. **A dev setup on the owner's machine.** It uses the Firebase emulators
   (auth + Firestore), so development never touches real data.
8. **Export.**
   - A command that dumps the whole game database to a plain JSON file,
     without needing Firebase's paid plan.
   - A nightly backup on the server that uses it.
   - Accounts can be exported with Firebase's own tool (password hashes
     included). The doc for running the server says how.

## Non-goals (this step)
- **Facebook, TikTok and other login methods.** Facebook is a later Firebase
  setting. TikTok is not built into Firebase and is decided later.
  Instagram login for ordinary accounts was shut down by Meta (to be
  re-checked when that work starts).
- **The server checking earned points.** Today the page tells the relay what
  it earned, with a cap. A real fix is its own project, **right after this
  one and before the public opening**.
- **Economy, 3D and changes to the game rules.**

## Anti-goals (a failure even if it works)
- **Unsafe passwords or tokens.**
  - Passwords never reach our server.
  - The admin password and Firebase keys never go into the repo, a URL, the
    browser or logs.
- **The database on the per-tick path.** Lockstep traffic never touches
  Firestore. Writes stay batched, as the JSON adapter does today
  (`WORLD_FLUSH_MS`).
- **Guests pushed to register**, or no-login play getting worse.
- **Lock-in.** Leaving Firebase must mean writing one new storage adapter and
  one new auth adapter, nothing in the game.

## Constraints (standing project rules)
- **Hexagonal architecture.**
  - Login is a **port** (verify a token → a stable player id) with a
    Firebase adapter.
  - Storage stays a port with adapters.
  - The core never knows Firebase exists.
- **SOLID, small single-purpose classes.** Dependencies come through
  constructors, and classes never read `process.env` (Ruling R1 of the
  split).
- **Code style.** No HTML in JS. Dispatch tables instead of nested ifs. MVC
  on the page.
- **Text and numbers.** Player-facing text is English via the lang files.
  Numbers go in config (`src/config/numbers.js`).
- **Maps come only from data.**
- **The admin password** lives only in `PAC_ADMIN_PASS` /
  `~/.pacman-admin-pass`, or a container secret in production.
- **Browser storage (owner, 2026-11-20).** The old "nothing in localStorage /
  sessionStorage / cookies" rule existed for local testing of two tabs in one
  browser. It is lifted for identity: see Decisions D1.
- **Tests.** Unit tests by default. The full check
  (`PAC_DEBUG_OPEN=1 zsh _v9-work/checkall.sh`) runs only for big breaking
  changes. Existing tests are never edited without the owner's yes.

## Approaches considered
- **A) A self-hosted login server (Keycloak) plus our own PostgreSQL in
  containers.** It is safe and complete, but heavy and has the most to run.
- **B) Our own login code.** Light, but we would write the most dangerous code
  ourselves.
- **C) A hosted service, chosen by the owner.** Within C:
  - **C1) Firebase: login + Firestore. Chosen.** Mails are free and
    unlimited enough, there is no idle pause, it fits the earlier "storage
    port, Firebase later" note, and export exists.
  - **C2) Supabase: login + Postgres.** Its free mails are throttled to a few
    an hour, and an idle project is paused after a week.
  - **C3) Firebase login with our own Postgres.** Dropped because the owner
    wants one service for both.

## How it fits today's code
- **Who a player is.** Today a player id is the tab's CID (`ws.cid`). Every
  store section is keyed by it: `squares`, `records`, `known`, `wallets`.
  - With login, a logged-in player's id becomes their Firebase `uid`.
  - A guest keeps the CID, which is never persisted beyond today's vacating
    rules.
- **Proving who you are.** The page sends its Firebase ID token to the
  relay.
  - The relay verifies it through the auth port (`firebase-admin` in the
    adapter) and binds that connection to the uid.
  - On login mid-session, the relay moves the guest's holdings
    (CID → uid) in one store operation.
- **The Firestore adapter** implements the same async methods as the JSON
  adapter, and the same validation applies to what it reads back.
- **Configuration.** The relay reads Firebase project and credential
  settings from env at the same moment other `PAC_*` values are read, and
  passes them in. With none set, it runs as today: memory or JSON file, no
  login button.
- **nginx.**
  - It serves the static page and proxies `/room` (WebSocket) and the HTTP
    routes to the relay.
  - It sets the https headers and limits request rates.

## Decisions (owner, after the builder check)
- **D1 Every player has an id, guests too; the server gives it.** The cookie
  holds one JSON record with an entry per player id:
  `{"<id>": {…that player's traits…}, "<id2>": {…}}`. So one browser can hold
  several players: two tabs can be two different guests, even locally and not
  logged in. Firebase keeps its login in the browser as usual. A guest is
  still a guest: the world-map vacating rule for guest squares is unchanged.
  - *My call:* each tab remembers which entry is its own (per-tab memory that
    survives a reload of that tab); a new tab asks the server for a new id
    unless the player picks an existing one.
  - *My call:* the server issues the id together with a secret; a tab proves
    an id with its secret, so editing the cookie cannot take over another
    player.
  - **Owner:** the entry may hold anything that comes up about that player,
    the wallet included.
  - *My call:* it is a **copy** the server writes for the page (show it fast,
    offline, after a reload). The server's data stays the truth and is never
    read back from the browser for points, squares or wallet. In a game open
    to everyone, a browser-side copy that counts would be edited to cheat.
  - *My call:* the record lives in the browser's own storage (localStorage),
    still one JSON record keyed by player id. A cookie is capped at about
    4 KB and travels with every request, so several players with wallets and
    ledgers would not fit.
- **D2 Guest logs in to an account that already has a square:** the account
  wins. Its square stays, the guest's square is freed, the guest's points are
  added to the account's wallet (one ledger entry).
- **D3 Email not confirmed = guest.** Until confirmed the player plays as a
  guest (square vacates) and sees a "confirm your email" note. The auth port
  returns uid plus a verified flag; only verified (or Google) counts.

## My calls (from the builder check; the owner may override)
- **C1 Same account live in two tabs/devices:** the newer connection takes
  over the seat (like a reload); the older one gets an English notice and goes
  to the lobby. (Two guests in two tabs need no switch: D1 gives each its
  own id.)
- **C2 Keys:** Firebase's public web config is served to the page (it is
  public by design). The server's service-account credential lives only in a
  container secret. The browser never talks to Firestore: all data goes
  through the relay and the Firestore rules deny every client.
- **C3 Logout mid-session:** back to the lobby as a guest with the browser's
  guest id. Others keep seeing today's anonymous tag, never the Google name or
  email.
- **C4 Abandoned accounts:** every player document gets a "last seen" time
  from the start; an inactivity rule that frees squares comes later.
- **C5 Start empty:** the current JSON world (keyed by tab CIDs) is not
  imported. Production starts on the free Spark plan; batched writes and the
  nightly export are sized to its daily limits, and the export is read in
  pages through the relay.

## Left to the builder
- Firestore document layout.
- Exact container images.
- The certificate tool (certbot or similar).
- How the dev emulators are started.
- Rate-limit numbers (in config).
- The wording of new English texts.
- How the CID → uid move is made atomic.
