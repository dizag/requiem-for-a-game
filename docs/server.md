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
| `relay`   | The game relay (`net-server.js`). No published port: only nginx and the backup reach it, as `relay:8766`. |
| `site`    | Starts, copies the page files out of the relay image into the `site` volume, and stops. |
| `nginx`   | Port 80: only the Let's Encrypt challenge and a 301 to https. Port 443: the page, `/room` (the game socket) and the relay's other routes. `/export`, `/drop` and `/debug` give 404 from outside. |
| `certbot` | Gets the first certificate, then runs `certbot renew` every 12 h. |
| `backup`  | Every night exports the whole game database into the `backups` volume and keeps the newest 14 files. |

The numbers (request limits, renew period, backup count and hour) are in
`deploy/limits.env`. The settings are in `deploy/.env`. The secrets are
files in `deploy/secrets/`. Nothing secret is in the repo.

### How nginx gets the page

The `site` service copies the page files (`*.html`, the top-level `*.js`,
`src/`, `mazes/`) from the relay image into the `site` volume at every
start, and nginx serves them from that volume. A request for a file the
volume does not have goes on to the relay, so nginx serves exactly what the
relay serves today (`/` is `pacman-scroll-maze.html`), and the relay's own
routes (`/rooms`, `/room-map`, `/auth-config`, `/ident`, ...) work as
before. A read-only bind of the repo was not chosen: it would also expose
`deploy/secrets/` and `.git`.

### Client addresses

nginx replaces any `X-Forwarded-For` the browser sends with the real client
address, and the relay runs with `PAC_TRUST_PROXY=1`, so the `/ident` limit
counts each player on their own address, not nginx's.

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
- `PAC_FIREBASE_PROJECT`: the Firebase project id (empty: guests only, no login).
- `PAC_FIREBASE_WEB`: the page's public Firebase web config (Firebase
  console, Project settings, Your apps), as one line of JSON in single
  quotes: `PAC_FIREBASE_WEB='{"apiKey":"...","authDomain":"...","projectId":"..."}'`.
  This config is public by design; it is not the service account.

In the Firebase console, Authentication, Settings, Authorized domains: add
your subdomain.

## 4. The secrets

Put three files in `deploy/secrets/` (git-ignored). Type or copy them on the
server; never commit them, paste them in chat or put them in a URL.

| File | What it holds |
|------|---------------|
| `deploy/secrets/admin_pass` | The admin password, on one line. |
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

### Restoring a backup with PAC_DATA

A backup file is the relay's JSON data format, so the relay loads it with
`PAC_DATA`. The relay uses a JSON file only when there is no Firebase
project (with one, Firestore wins), so a restore runs on the file:

1. Copy the backup into the relay's `data` volume:
   ```
   docker compose -f deploy/compose.prod.yml --env-file deploy/.env cp pac-<time>.json relay:/data/world.json
   ```
2. In `deploy/.env`, add `PAC_DATA=/data/world.json` and empty
   `PAC_FIREBASE_PROJECT=` (login is off while it runs on the file).
3. Run the `up -d` command again. The relay loads the file and saves to it
   from then on.

To go back to Firestore, remove `PAC_DATA` and set the project again.
Loading a backup file into Firestore is not a tool yet.

## 8. Exporting the accounts

The game data is in the backups; the login accounts are in Firebase
Authentication. Export them with the Firebase CLI:

```
firebase auth:export accounts.json --format=json --project <id>
```

`accounts.json` includes the password hashes. Keep that file private: not
in the repo, not in chat, not on a shared drive.
