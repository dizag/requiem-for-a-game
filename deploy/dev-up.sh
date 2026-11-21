#!/bin/sh
# deploy/dev-up.sh — start the dev game for the home network (docs/server.md,
# "Dev"). The first time, it makes deploy/dev.env with this machine's
# guest-id key (git-ignores it; the key is never printed). Then it builds and
# starts the dev compose and prints the address to open on the other devices.
set -e
here=$(cd "$(dirname "$0")" && pwd)
env_file="$here/dev.env"
if [ ! -s "$env_file" ]; then
  umask 077
  printf 'PAC_ID_KEY=%s\n' "$(openssl rand -hex 32)" > "$env_file"
  echo "made $env_file (this machine's guest-id key)"
fi
docker compose -f "$here/compose.dev.yml" up -d --build --wait
ip=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || hostname -I 2>/dev/null | cut -d' ' -f1)
echo "on this computer:      http://127.0.0.1:8787"
[ -n "$ip" ] && echo "on the home network:   http://$ip:8787"
