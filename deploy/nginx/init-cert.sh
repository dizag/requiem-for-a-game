#!/bin/sh
# deploy/nginx/init-cert.sh — containers-login Task 13: the https certificate.
# One script, two roles (compose.prod.yml):
#   nginx   — a start-up hook (/docker-entrypoint.d): a self-signed dummy
#             certificate when there is none, so nginx starts; then a
#             background watcher that runs nginx -s reload when the
#             certificate file changes (the first real one, each renewal).
#   certbot — the certbot service: while certbot has no real certificate,
#             the dummy is replaced by certbot certonly --webroot (retried
#             every CERT_RETRY s); then certbot renew every RENEW_EVERY.
# Numbers: deploy/limits.env. No secret passes through here.
set -eu

: "${PAC_DOMAIN:?PAC_DOMAIN is empty: set it in deploy/.env}"
LIVE="/etc/letsencrypt/live/$PAC_DOMAIN"
WEBROOT=/var/www/certbot
# certbot's own record of the real certificate; none = only the dummy (or nothing)
RENEWAL="/etc/letsencrypt/renewal/$PAC_DOMAIN.conf"

sum_of() { cat "$LIVE/fullchain.pem" 2>/dev/null | md5sum; }

# ---- nginx role
make_dummy() {
  [ -s "$LIVE/fullchain.pem" ] && return 0
  command -v openssl >/dev/null 2>&1 || apk add --no-cache openssl >/dev/null
  mkdir -p "$LIVE"
  openssl req -x509 -nodes -newkey rsa:2048 -days "$DUMMY_DAYS" -subj "/CN=$PAC_DOMAIN" \
    -keyout "$LIVE/privkey.pem" -out "$LIVE/fullchain.pem" 2>/dev/null
  echo "init-cert: self-signed start-up certificate for $PAC_DOMAIN"
}
watch_cert() {
  last=$(sum_of)
  while :; do
    sleep "$CERT_CHECK"
    now=$(sum_of)
    if [ -s "$LIVE/fullchain.pem" ] && [ "$now" != "$last" ]; then
      nginx -s reload && echo "init-cert: nginx reloaded with the new certificate"
      last=$now
    fi
  done
}
role_nginx() {
  make_dummy
  watch_cert &
}

# ---- certbot role
issue_real() {
  # certbot will not write over a live directory it did not make, so each
  # try first drops the dummy. nginx keeps the dummy it loaded; its hook
  # makes a new one if nginx restarts before the real one is there.
  until rm -rf "$LIVE" "/etc/letsencrypt/archive/$PAC_DOMAIN" \
        && certbot certonly --webroot -w "$WEBROOT" -d "$PAC_DOMAIN" --email "$PAC_EMAIL" \
             --agree-tos --no-eff-email --non-interactive; do
    echo "init-cert: certonly failed; again in $CERT_RETRY s (DNS A record, port 80?)"
    sleep "$CERT_RETRY"
  done
}
role_certbot() {
  : "${PAC_EMAIL:?PAC_EMAIL is empty: set it in deploy/.env}"
  [ -f "$RENEWAL" ] || issue_real
  while :; do
    certbot renew --webroot -w "$WEBROOT" --non-interactive || echo "init-cert: renew failed"
    sleep "$RENEW_EVERY"
  done
}

# the role: the argument (certbot), else nginx (the entrypoint hook has none)
case "${1:-nginx}" in
  nginx) role_nginx ;;
  certbot) role_certbot ;;
  *) echo "usage: init-cert.sh [nginx|certbot]" >&2; exit 1 ;;
esac
