# Players tab and Google-only admin login — design

Date: 2026-12-21. Owner request, in plain words: "I want an admin page where I
see the players: logged-in ones with a history of who played, when and for how
long; guests by nickname or their default id; both with IP and location." And:
"catch someone who causes trouble and stop them." And: "the admin page login
must work only for my e-mail."

## Why

- See how many people play and from where.
- Find a player who causes trouble and stop them.
- Keep IP and time so we know who played, when and for how long.
- The history is kept **forever**: if the game is ever sold, the player
  history is part of what is sold. Nothing is deleted on a timer.

## Goals

1. **Admin login = Google only, for one e-mail.** The admin page signs in with
   Google (the same Firebase project as the game). The relay verifies the
   Firebase ID token and accepts it only when the token's e-mail equals
   `PAC_ADMIN_EMAIL` and Google marks it verified. The password field goes
   away from the page. Watching a room from the admin page uses the same
   token, not the password.
2. **The nickname is kept on the server.** The lobby's "display name" is sent
   to the relay and stored with the player (guest or account). It survives a
   reload. At the first Google login with no nickname yet, the default is the
   first name from the Google token; the player can change it.
3. **Visits.** One visit = one browser tab of one player, from its first
   identified socket to its last socket closing (a short grace joins quick
   reconnects and room changes into one visit). A visit stores: player id,
   kind (guest/account), nickname at the time, IP, country, city, start, end,
   length. Visits are append-only and kept forever.
4. **Player directory.** One entry per player: nickname, kind, first seen,
   last seen, last IP, last country/city, total play time, visit count.
5. **Location from IP on our own server.** A free offline IP-to-city table
   (DB-IP "IP to City Lite", CC BY 4.0, monthly file) read by the relay. No
   IP is sent to an outside service. Accuracy: country and city (the city may
   be wrong).
6. **Players tab on the admin page:**
   - top: playing now, played today, played in the last 7 days, by country;
   - the player list: name (nickname, or the guest id), kind, last IP,
     country/city, last seen, total time; sortable, with a search box;
   - a player's card: their visits (start, end, length, IP, place), newest
     first, paged;
   - a **Stop** button on the card.
7. **Stopping (bans).** The owner picks: this player only, or this player and
   the IP; and the length: 1 day, 7 days, forever. A stopped player or IP is
   refused at the socket's ident (and an IP ban also at connect), and the
   sockets already open are closed. Bans are listed on the tab and can be
   lifted. Bans are kept (lifting one marks it lifted, it is not deleted).

## Non-goals

- No player-facing changes beyond the nickname being kept.
- No e-mail or Google name is shown to other players; the Google first name
  is only the nickname's default.
- No outside geo service, no paid plan.

## Constraints

- Firestore free tier: 20 000 writes / day, 50 000 reads / day. One visit
  write at its end + one directory write per visit end; nickname writes only
  when it changes. The directory is read once at relay start; a player's
  visits are read only when the owner opens their card (paged).
- Guests already stop writing before the daily reserve (FS_ACCOUNT_RESERVE_PCT);
  visits of guests follow the same rule.
- The admin e-mail lives only in the server's `deploy/.env`
  (`PAC_ADMIN_EMAIL`), never in the public repo.
- `/export`, `/debug`, `/drop` keep their Basic-auth password: they are never
  proxied by nginx and are used only by the backup and the tools inside the
  server. The admin **page** never uses the password again.
- Personal data (IP, location): the privacy policy page (planned for
  Facebook/TikTok) must say we keep IP, location and play times, for how long
  (indefinitely) and why (security and stopping abuse; the game's history).
- Hexagonal + SOLID: the geo lookup is a port (GeoPort) with the DB-IP
  adapter and a fake; visits and directory go through the storage port (JSON
  store locally, Firestore live); the admin identity check is its own small
  class; texts in the English lang file; numbers in the config file; no HTML
  in JS (templates in admin.html).

## Approaches considered

- **Admin login:** (a) Google only — chosen by the owner; (b) Google + the
  password as a fallback — rejected by the owner.
- **Geo:** (a) offline DB-IP City Lite on our server — chosen: free, no IP
  leaves the server; (b) an outside API (ip-api etc.) — sends every player's
  IP out, has rate limits; (c) country only — less useful for the owner.
- **Visits storage:** (a) one doc per visit, append-only, plus a directory
  doc per player — chosen: cheap writes, history forever, a card reads only
  its player's visits; (b) visits inside the player doc — grows without end,
  Firestore caps a doc at 1 MiB.

## Left to the builder

- The exact grace that joins reconnects into one visit (a number in config).
- Page size of a player's visits; the list's default sort (last seen).
- How the DB-IP file reaches the server (a script that downloads it monthly
  into the data volume); the relay runs without it (place shows "?").
