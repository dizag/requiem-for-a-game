# Running the game server (production)

One command starts everything on your subdomain: the relay, nginx with
https, certbot and the nightly backup. First on a free Oracle Cloud VM; the
same steps work on any paid VPS.

```
docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d
```

## What runs

| Service   | What it does |
|-----------|--------------|
| `relay`   | The game relay (`net-server.js`). No published port: only nginx and the backup reach it, as `relay:8766`. The opt-in `compose.udp.yml` adds UDP 8790 for the frame channel (below). |
| `site`    | Starts, copies the page files out of the relay image into the `site` volume, and stops. |
| `nginx`   | Port 80: only the Let's Encrypt challenge and a 301 to https. Port 443: the page files and an allow-list of relay paths (below). Everything else, `/export`, `/drop` and `/debug` included, is a 404. |
| `certbot` | Gets the first certificate, then runs `certbot renew` every 12 h. |
| `backup`  | Every night exports the whole game database into the `backups` volume and keeps the newest 14 files, then appends the new visits to a monthly file there. Once a day it also runs `/geo-update.sh` (the geo file, below). |

The numbers (request limits, renew period, backup count and hour) are in
`deploy/limits.env`. The settings are in `deploy/.env`. The secrets are
files in `deploy/secrets/`. Nothing secret is in the repo.

### How nginx gets the page

The `site` service copies the page files (`*.html`, the top-level `*.js`,
`src/`, `mazes/`) from the relay image into the `site` volume at every
start, and nginx serves them from that volume (`/` is `index.html`, the
conquest app). A read-only bind of the repo was not chosen: it would also
expose `deploy/secrets/` and `.git`.

Static files carry `Cache-Control: no-cache` with an ETag, so a reload asks
"changed?" and gets a short 304, and they have no request limit (the app
loads about 140 modules at once).

### What reaches the relay (the allow-list)

nginx sends only these paths to the relay, each as its literal path:

| Path | Used by |
|------|---------|
| `/room` | the game socket (WebSocket), both pages |
| `/ident` | a new guest id (POST), with its own slower limit |
| `/auth-config` | the page's public Firebase web config |
| `/rooms` | the lobby's room list |
| `/room-map` | one room code's map |

Everything else that is not a file of the site volume is a 404 from
nginx. The admin-only `/export`, `/drop` and `/debug` are never reachable
from outside (the backup reaches `/export` inside). The relay also refuses
any path with a backslash (400). A new HTTP route the page needs must be
added to `deploy/nginx/site.conf.template`.

### Client addresses

nginx replaces any `X-Forwarded-For` the browser sends with the real client
address, and the relay runs with `PAC_TRUST_PROXY=1`, so the `/ident` limit
counts each player on their own address, not nginx's.

### Player ids

The public relay runs with `PAC_RAW_IDS=0`: a player id the browser sends
by itself is never trusted, only a signed id ticket. A relay started by hand
at home without the switch still trusts it while there is no Firebase
project (the old page and the LAN tests need that).

## 1. The server

### Oracle Cloud (free tier)

1. Create an "Always Free" VM (Ampere A1 or AMD, Ubuntu 24.04). Save the SSH
   key it gives you.
2. Open ports 80 and 443 in two places:
   - In the VM's subnet: Networking, the VCN, Security Lists, the default
     list. Add ingress rules for TCP 80 and TCP 443 from `0.0.0.0/0`.
   - On the VM itself (Oracle's Ubuntu image blocks them in iptables):
     ```
     sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 80 -j ACCEPT
     sudo iptables -I INPUT 6 -m state --state NEW -p tcp --dport 443 -j ACCEPT
     sudo netfilter-persistent save
     ```
3. Install Docker with the compose plugin:
   ```
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER    # then log out and back in
   ```

### A paid VPS

The same steps. Most VPS hosts have no extra firewall; if yours has one
(a panel or `ufw`), open TCP 80 and 443 there. Install Docker the same way.

## 2. DNS

At your domain's DNS provider, add an **A record** for the subdomain (for
example `play`) pointing at the server's public IP. Wait until
`dig +short <your subdomain>` shows that IP: the certificate needs it.

## 3. The code and the settings

```
git clone <the repo> pacman-conquest && cd pacman-conquest
cp deploy/.env.example deploy/.env
```

Fill in `deploy/.env` (it is git-ignored):

- `PAC_DOMAIN`: the full subdomain, for example `play.example.org`.
- `PAC_EMAIL`: where Let's Encrypt writes about the certificate.
- `PAC_FIREBASE_PROJECT`: the Firebase project id. Empty: guests only, no
  login, and the world is saved in `/data/world.json` in the relay's `data`
  volume (it survives restarts). With a project, the world is in Firestore
  and that file is not used.
- `PAC_FIREBASE_WEB`: the page's public Firebase web config (Firebase
  console, Project settings, Your apps), as one line of JSON in single
  quotes: `PAC_FIREBASE_WEB='{"apiKey":"...","authDomain":"...","projectId":"..."}'`.
  This config is public by design; it is not the service account.
- `PAC_ADMIN_EMAIL`: your Google account's e-mail, or several separated by
  commas (spaces and upper case do not matter). Only these accounts can
  open `admin.html` (Sign in with Google), and only they see the admin icon
  beside Settings in the game. Empty: the admin login is off.
  It lives only in `deploy/.env`: never in the repo, a commit or chat.

`PAC_GEO_DB` is set by the compose file, not here: `/geo/dbip-city-lite.mmdb`
in the `geo` volume (below).

In the Firebase console, Authentication, Settings, Authorized domains: add
your subdomain. Authentication, Sign-in method: turn on Google (the admin
page signs in with it).

## 4. The secrets

Put three files in `deploy/secrets/` (git-ignored). Type or copy them on the
server; never commit them, paste them in chat or put them in a URL.

| File | What it holds |
|------|---------------|
| `deploy/secrets/admin_pass` | The admin password, on one line: a long random one, for example from `openssl rand -base64 32 > deploy/secrets/admin_pass`. Wrong tries are slowed per client address and for everyone (`ADMIN_*` in `src/config/relay-numbers.cjs`). |
| `deploy/secrets/id_key` | The guest-id signing key, for example from `openssl rand -hex 32 > deploy/secrets/id_key`. |
| `deploy/secrets/firebase_sa.json` | The Firebase service-account key (Firebase console, Project settings, Service accounts, Generate new private key). |

```
mkdir -p deploy/secrets && chmod 700 deploy/secrets
# ...create the three files...
chmod 644 deploy/secrets/*
```

The directory is closed to other users of the server; the files are
readable so the relay, which runs as a non-root user, can read them inside
its container (Docker mounts each one at `/run/secrets/<name>`). Without a
Firebase project, `firebase_sa.json` still has to exist; an empty file is
fine.

## 5. The Firestore rules

The game reaches Firestore only through the relay's service account, so the
rules deny every browser read and write (`deploy/firestore.rules`). Deploy
them once with the Firebase CLI, from your own computer:

```
cd deploy
firebase deploy --only firestore:rules --project <id>
```

(`deploy/firebase.json` points the CLI at the rules file.)

## 6. Start

From the repo root:

```
docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d
```

The first start builds the relay image. nginx starts at once with a
temporary self-signed certificate; certbot then gets the real one (it
retries every 5 minutes until DNS and port 80 work), and nginx reloads by
itself within a minute. Open `https://<your subdomain>`.

Look at it:

```
docker compose -f deploy/compose.prod.yml --env-file deploy/.env ps
docker compose -f deploy/compose.prod.yml --env-file deploy/.env logs -f certbot relay
```

Update to new code: `git pull`, then the same `up -d` command with `--build`.

## UDP frame channel

The game's input frames (I, F, N, p, H) can go over a WebRTC DataChannel
(unordered, no retransmits) instead of the WebSocket. Over TCP one lost
packet holds back every frame after it, so a seat behind a lossy link
falls behind and gets cut (LAG_CUT). The lockstep already re-sends every
code in each batch's tail, so a lost datagram costs nothing.

- **The browser and the relay talk directly.** There is no TURN server and no
  STUN server. The relay has a public address, and it learns the
  browser's address from the browser's own checks.
- **The WebSocket still does everything else.** It carries the sign-in, the
  lobby, every control message, and the offer/answer/candidates for the
  channel (`rtc-offer`, `rtc-answer`, `rtc-ice` on `/room`).
- **nginx does not change.**
- **The WebSocket is also the fallback.** A browser that cannot reach the UDP
  port, or a relay without `PAC_UDP_PORT`, plays on the WebSocket as before.
  If the channel dies mid-game, the page goes back to the WebSocket and
  re-sends its codes from the relay's last ack.
- **A page can opt out.** `?udp=0` keeps that page on the WebSocket.

It is opt-in, as the override `deploy/compose.udp.yml`. Without it the
relay runs as before. Settings:

| Variable | Value |
|---|---|
| `PAC_UDP_PORT` | `8790`, set by the override. All channels share this one UDP port (ICE mux). Empty means off. |
| `PAC_UDP_PUBLIC_IP` | The server's public IPv4, in `deploy/.env` (local only). The relay announces it to the browsers. The override refuses to start without it. |
| `PAC_UDP_BIND` | Optional bind address. The default is all addresses. |
| `PAC_UDP_LOSS` | Tests only: the share (0..1) of datagrams dropped both ways. Never set it on a live server; the relay warns in its log. |

The override publishes `8790:8790/udp`. The server's firewall must let
that port in, and on OCI that takes two steps:

1. In the VCN's Security List, add an ingress rule: source `0.0.0.0/0`,
   protocol UDP, destination port `8790`. This stays in Always Free.
2. On the instance itself (Ubuntu images on OCI reject by default):

   ```
   sudo iptables -I INPUT -p udp --dport 8790 -j ACCEPT
   sudo netfilter-persistent save
   ```

Then set `PAC_UDP_PUBLIC_IP=<public IPv4>` in `deploy/.env` and run
`docker compose -f deploy/compose.prod.yml -f deploy/compose.udp.yml up -d relay`.
Every later `docker compose` command for the stack must name both files.
To turn the channel off, run the same command without the override.
The relay logs `[udp] канал за кадрите: UDP 8790 · публичен …` at start. In
the game, `net.status().link.kind` is `"rtc"` for a page on the channel, and
the network log (PAC_NETLOG) records each switch as `seat.tr`.

Behind Cloudflare Tunnel there is no UDP path, so leave the override out.

## 7. Backups

The `backup` service runs `tools/export-db.cjs` every night at the hour in
`deploy/limits.env` (`BACKUP_HOUR`, UTC) and keeps the newest `BACKUP_KEEP`
files in the `backups` volume. It talks to the relay inside (nginx blocks
`/export` from outside) and reads the admin password from the
`admin_pass` secret.

One backup now, and copying the files out:

```
docker compose -f deploy/compose.prod.yml --env-file deploy/.env exec backup sh /backup.sh once
docker compose -f deploy/compose.prod.yml --env-file deploy/.env exec backup ls -l /backups
docker compose -f deploy/compose.prod.yml --env-file deploy/.env cp backup:/backups/pac-<time>.json .
```

### Visits (who played, when, from where)

After a good backup, `tools/export-visits.cjs` appends the visits that ended
since the last run to `/backups/visits-<YYYY-MM>.jsonl` (UTC month). Its
cursor is `/backups/visits.since`. These files are never pruned: the visits
are kept for good. They hold the players' IP addresses and places, so keep
copies private.

The **first** run has no cursor and reads every visit in Firestore once
(one read per visit; the free tier allows 50 000 reads a day). Later runs
read only the new ones. If the visits ever pass about 40 000 before the
first run, run it on a quiet day, or by hand:

```
docker compose -f deploy/compose.prod.yml --env-file deploy/.env exec backup sh /backup.sh once
```

### The geo file (the place of an address)

The relay names a player's country and city from an offline DB-IP City Lite
file (free, CC-BY 4.0, a new one each month), `PAC_GEO_DB`
(`/geo/dbip-city-lite.mmdb`). It sits in its own `geo` volume: the backup
service writes it, the relay mounts it read-only, and the backup never sees
the `data` volume. Each day the backup loop runs `/geo-update.sh`
(`deploy/geo-update.sh`), which downloads only when the file is 25 days old
or more. Without the file the place shows "?". The first file, once, by hand:

```
docker compose -f deploy/compose.prod.yml --env-file deploy/.env exec backup sh /geo-update.sh
```

The relay picks up a new file within an hour (`GEO_RECHECK_MS`). Memory: the
update holds the download and the unpacked file (at most `GEO_MAX_BYTES`,
256 MiB) at once for a moment, and the relay keeps the unpacked file (about
130 MB) in memory. Neither container has a memory limit; on a 1 GB AMD
micro VM, run the first update at a quiet time, or use an Ampere A1 VM.

### Firestore indexes

The new queries need no composite index. On the live project they run on
Firestore's automatic single-field indexes, which are on unless you exempt
the fields:

| Collection | Query | Index |
|------------|-------|-------|
| `visits` | `end > x`, order by `end`, then `__name__` (the export cursor) | single-field `end` ascending (automatic) |
| `visits` | one player's visits: `__name__` between `<pid>~` and `<pid>~\uf8ff`, order by `__name__` ascending, newest first as the id inverts the start (the admin page's history) | the document key (automatic) |
| `directory`, `bans` | the whole collection, by `__name__` | the document key (automatic) |

Do not add a single-field exemption for `visits.end`. If Firestore ever
answers a query with "requires an index", the error carries a link that
creates it; open it in the Firebase console. Note: the Firestore emulator
refuses the descending key scan of the history query ("does not support
descending key scans"), so that one query is proven only on the live
project: open a player's history on the admin page once after the deploy.

### Restoring a backup (PAC_DATA, or import-db into Firestore)

A backup file is the relay's JSON data format, so the relay loads it with
`PAC_DATA`. The compose file sets `PAC_DATA=/data/world.json` (the `data`
volume). The relay uses that file only when there is no Firebase project:
with one, Firestore wins. So:

- **Guests-only mode** (`PAC_FIREBASE_PROJECT` empty): the world already
  lives in `/data/world.json`. To restore, stop the relay, copy the backup
  over it, start again:
  ```
  docker compose -f deploy/compose.prod.yml --env-file deploy/.env stop relay
  docker compose -f deploy/compose.prod.yml --env-file deploy/.env run --rm --no-deps \
    -v "$PWD/pac-<time>.json:/in.json:ro" --entrypoint cp relay /in.json /data/world.json
  docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d
  ```
  (The relay is stopped first so it cannot write its own copy over the
  restored file.)
- **With Firebase**: `tools/import-db.cjs` loads the backup into Firestore
  through the relay's own Firestore store (its batches and its daily write
  budget). It runs in the relay's container, so it has the same project
  and service-account secret; it never prints them. Stop the relay first
  (its writes share Firestore's daily quota and it would keep its old
  copy in memory), look at what the import would do, then confirm:
  ```
  docker compose -f deploy/compose.prod.yml --env-file deploy/.env stop relay
  docker compose -f deploy/compose.prod.yml --env-file deploy/.env run --rm --no-deps \
    -v "$PWD/pac-<time>.json:/in.json:ro" relay node tools/import-db.cjs --in /in.json
  docker compose -f deploy/compose.prod.yml --env-file deploy/.env run --rm --no-deps \
    -v "$PWD/pac-<time>.json:/in.json:ro" relay node tools/import-db.cjs --in /in.json --confirm
  docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d
  ```
  Without `--confirm` it only prints the counts (squares, records,
  players, the records and players it would drop, the doc writes) and
  writes nothing. The backup is the truth: records and players that are
  not in it are dropped; a square not in it stays (the count is printed).
  A restore that needs more writes than today's import share
  (`FS_DAILY_WRITES` minus `FS_ACCOUNT_RESERVE_PCT` in
  `src/config/relay-numbers.cjs`) is refused before anything is written;
  run it the next UTC day. If a write fails it stops and says how far it
  got; running it again is safe (it writes the same docs). Exit codes: 0
  ok, 1 a bad file or a failed write, 2 no `PAC_FIREBASE_PROJECT`, 3 over
  the budget.

## Network log (for one test game)

Off by default. To find out why a player falls behind (network, their
machine, or LAG_CUT / D too strict), turn it on for one game in
`deploy/.env`:

```
PAC_NETLOG=/data/netlog.jsonl
PAC_NETLOG_LEVEL=frames
```

then `up -d` as in section 6 (the relay restarts: play no game meanwhile).
The file lands in the `data` volume, outside the served files (a path under
the repository is refused). Addresses are masked (IPv4 /24) unless
`PAC_NETLOG_IP=full`; they come from nginx's X-Forwarded-For. After the
game, copy it out and read the verdict:

```
docker compose -f deploy/compose.prod.yml --env-file deploy/.env cp relay:/data/netlog.jsonl ./netlog.jsonl
node tools/netlog/analyze.cjs netlog.jsonl
```

Then remove the two lines and `up -d` again. `frames` writes a line per
input (about 20 a second a seat): keep it to one game. The file never goes
into git (`.gitignore`) nor into chat (it holds the players' addresses).

## 8. Exporting the accounts

The game data is in the backups; the login accounts are in Firebase
Authentication. Export them with the Firebase CLI:

```
firebase auth:export accounts.json --format=json --project <id>
```

`accounts.json` includes the password hashes. Keep that file private: not
in the repo, not in chat, not on a shared drive.

## Dev

For playing at home: the relay on the Firebase emulators (Auth and
Firestore), with login working and no real Firebase anywhere, open to the
other devices on the home network. The project is
`demo-pacman`: a `demo-` project id is one the emulators keep to
themselves, so nothing reaches a real Firebase project, and no service
account, admin password or other secret is needed.

```
sh deploy/dev-up.sh
```

The first time it makes `deploy/dev.env` (git-ignored) with this machine's
guest-id key, so guests keep their ids across restarts. Then it builds and
starts the compose below and prints the address to open on the other
devices (`http://<this computer's address>:8787`). By hand, the same is:

```
docker compose -f deploy/compose.dev.yml up -d --build
docker compose -f deploy/compose.dev.yml down      # stops; keeps accounts and the world
docker compose -f deploy/compose.dev.yml down -v   # stops and wipes them
```

| Service     | What it does |
|-------------|--------------|
| `emulators` | `firebase emulators:start --project demo-pacman --only auth,firestore` (firebase-tools pinned in `deploy/Dockerfile.emulators`): Auth on port 9099, Firestore on 8080, as in `firebase.json`, which also points the rules at `deploy/firestore.rules`. Auth (9099) is open to the home network, since the page's login talks to it; Firestore stays on this computer, on port 8180 (8080 is often taken). Their data is saved to the `emulator-data` volume when they stop and loaded back at start. |
| `relay`     | The relay on port 8787 (open to the home network; `/` is the game, `PAC_HOME_PAGE`), on the emulators (`FIRESTORE_EMULATOR_HOST`, `FIREBASE_AUTH_EMULATOR_HOST`). Its `PAC_FIREBASE_WEB` carries `"emulator":"http://{host}:9099"`: the page fills in the host it was opened from, so its login goes to the auth emulator on this computer from any device. The guest-id key comes from `deploy/dev.env`. |

Open `http://127.0.0.1:8787`. Sign-up works; the confirmation e-mail is not
sent, the auth emulator prints its link in the `emulators` log instead.

Check the whole login path (a verified emulator user, then ident, auth and
profile over the relay's socket); it prints `ok`:

```
node tools/dev-smoke.cjs --url ws://127.0.0.1:8787/room
```

The gated emulator tests run against the same emulators from your computer:

```
FIRESTORE_EMULATOR_HOST=127.0.0.1:8180 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 \
  GCLOUD_PROJECT=demo-pacman node --test test-b0/firebase-emulator.test.mjs
```

Stop it and drop its data:

```
docker compose -f deploy/compose.dev.yml down -v
```
