// deploy-files.test.mjs — containers-login Task 13: the production deploy
// files (deploy/), checked as files only: no docker needed.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => (fs.existsSync(path.join(ROOT, f)) ? fs.readFileSync(path.join(ROOT, f), "utf8") : "");
const y = read("deploy/compose.prod.yml");
const ngx = read("deploy/nginx/site.conf.template");
const rules = read("deploy/firestore.rules");
const docs = read("docs/server.md");
const limits = read("deploy/limits.env");
const envEx = read("deploy/.env.example");
const docker = read("deploy/Dockerfile.relay");
const initCert = read("deploy/nginx/init-cert.sh");
const backup = read("deploy/backup.sh");
const relaySrc = read("net-server.js");

// the block of one compose service: from "  name:" to the next service
function service(name) {
  const m = y.match(new RegExp("\\n  " + name + ":\\n([\\s\\S]*?)(?=\\n  [a-z_]+:\\n|\\n[a-z]|$)"));
  return m ? m[1] : "";
}

test("compose has relay, nginx, certbot, backup and no secret values", () => {
  for (const s of ["relay:", "nginx:", "certbot:", "backup:"]) assert.ok(y.includes(s), s);
  assert.doesNotMatch(y, /PAC_ADMIN_PASS=\S/);
  assert.doesNotMatch(y, /PAC_ID_KEY=\S/);
  assert.match(y, /\/run\/secrets\/firebase_sa/);
  const relay = service("relay");
  for (const k of ["PAC_ADMIN_PASS_FILE", "PAC_FIREBASE_CREDENTIALS", "PAC_ID_KEY_FILE",
                   "PAC_FIREBASE_PROJECT", "PAC_FIREBASE_WEB"]) assert.match(relay, new RegExp(k), k);
  assert.match(relay, /PAC_TRUST_PROXY[=:]\s*"?1/);
  for (const s of ["admin_pass", "firebase_sa", "id_key"]) assert.match(relay, new RegExp("- " + s), s);
  for (const s of ["admin_pass", "firebase_sa", "id_key"]) {
    assert.match(y, new RegExp("\\n  " + s + ":\\n    file: \\./secrets/"), s + " is a file secret");
  }
});

test("relay publishes no port; nginx publishes 80 and 443", () => {
  assert.doesNotMatch(service("relay"), /ports:/);
  assert.doesNotMatch(service("backup"), /ports:/);
  const n = service("nginx");
  assert.match(n, /"80:80"/);
  assert.match(n, /"443:443"/);
  assert.match(n, /nginx:1\.27-alpine/);
});

test("the backup talks to the relay inside, with the secret file, no home pass file", () => {
  const b = service("backup");
  assert.match(b, /PAC_ADMIN_PASS_FILE[=:]\s*"?\/run\/secrets\/admin_pass/);
  assert.match(b, /- admin_pass/);
  assert.doesNotMatch(y, /pacman-admin-pass/);
  assert.match(b, /backups:\/backups/);
  assert.match(backup, /export-db\.cjs --url http:\/\/relay:8766/);
  assert.match(backup, /BACKUP_KEEP/);
});

test("players-admin T7: after a good backup the visits go to a monthly file; a failure keeps the loop; never pruned", () => {
  assert.match(backup, /export-visits\.cjs --url http:\/\/relay:8766 --cursor "\$DIR\/visits\.since"/);
  assert.match(backup, /--out "\$DIR\/visits-\$\(date -u \+%Y-%m\)\.jsonl"/);
  assert.match(backup, /prune\n\s*# [^\n]*\n\s*visits_once \|\| echo/, "after prune, and a failure does not fail the backup");
  assert.match(backup, /"\$DIR"\/pac-\*\.json/, "prune matches pac-*.json only");
  assert.doesNotMatch(backup, /rm [^\n]*visits/);
});

test("certbot renews every 12 h on the webroot", () => {
  const c = service("certbot");
  assert.match(c, /certbot\/certbot/);
  assert.match(initCert, /certbot certonly --webroot/);
  assert.match(initCert, /certbot renew/);
  assert.match(limits, /^RENEW_EVERY=12h$/m);
  assert.match(initCert, /nginx -s reload/);
});

test("limits.env holds the deploy numbers", () => {
  for (const l of ["RATE_HTTP=10r/s", "BURST_HTTP=40", "RATE_IDENT=30r/m", "BACKUP_KEEP=14"]) {
    assert.match(limits, new RegExp("^" + l + "$", "m"), l);
  }
  for (const k of ["RATE_HTTP", "BURST_HTTP", "RATE_IDENT"]) assert.ok(ngx.includes("${" + k + "}"), k);
});

test(".env.example names the settings and holds no secret", () => {
  for (const l of ["PAC_DOMAIN=", "PAC_EMAIL=", "PAC_FIREBASE_PROJECT=", "PAC_FIREBASE_WEB="]) {
    assert.match(envEx, new RegExp("^" + l + "$", "m"), l);
  }
  assert.doesNotMatch(envEx, /PASS|ID_KEY|CREDENTIALS/);
});

test("Dockerfile: node:24-slim, npm ci --omit=dev, non-root, net-server.js", () => {
  assert.match(docker, /^FROM node:24-slim/m);
  assert.match(docker, /npm ci --omit=dev/);
  assert.match(docker, /^USER node$/m);
  assert.match(docker, /CMD \["node","net-server.js"\]/);
  const ignore = read(".dockerignore");
  for (const p of ["deploy/secrets", "deploy/.env", ".git", "node_modules"]) assert.ok(ignore.includes(p), p);
});

test("nginx template uses ${PAC_DOMAIN} and no hard-coded domain", () => {
  assert.match(ngx, /server_name \$\{PAC_DOMAIN\};/);
  assert.match(ngx, /\/etc\/letsencrypt\/live\/\$\{PAC_DOMAIN\}\/fullchain\.pem/);
  const names = ngx.match(/\b[a-z0-9-]+\.(com|net|org|io|bg|eu|app|dev)\b/g) || [];
  // jsdelivr serves three.js (index.html's import map)
  const allowed = /(gstatic|googleapis|google|firebaseapp)\.com$|^jsdelivr\.net$/;
  assert.deepEqual(names.filter((n) => !allowed.test(n)), []);
});

test("nginx: port 80 only ACME and a 301; 443 has the security headers", () => {
  const http80 = ngx.slice(ngx.indexOf("listen 80"), ngx.indexOf("listen 443"));
  assert.match(http80, /\/\.well-known\/acme-challenge\//);
  assert.match(http80, /return 301 https:\/\/\$\{PAC_DOMAIN\}\$request_uri;/);
  assert.doesNotMatch(http80, /proxy_pass/);
  for (const h of ["Strict-Transport-Security", "X-Content-Type-Options", "Referrer-Policy",
                   "Content-Security-Policy"]) assert.ok(ngx.includes(h), h);
  assert.match(ngx, /https:\/\/www\.gstatic\.com/);
  assert.match(ngx, /identitytoolkit\.googleapis\.com/);
  assert.match(ngx, /securetoken\.googleapis\.com/);
  assert.match(ngx, /limit_req_zone .*rate=\$\{RATE_HTTP\}/);
  assert.match(ngx, /limit_req_zone .*rate=\$\{RATE_IDENT\}/);
});

// the allow-list: the only relay paths the pages use (routes.cjs table,
// src/app/*: fetch /auth-config, /rooms, /room-map, /stats, POST /ident, socket /room)
const ALLOW = ["/room", "/ident", "/auth-config", "/rooms", "/room-map", "/stats"];

test("nginx proxies only the allow-listed paths, each to its literal path", () => {
  const passes = ngx.match(/proxy_pass [^;]+;/g) || [];
  assert.equal(passes.length, ALLOW.length);
  for (const p of ALLOW) {
    const block = ngx.slice(ngx.indexOf("location = " + p + " {"));
    assert.ok(ngx.includes("location = " + p + " {"), p);
    assert.match(block.slice(0, block.indexOf("\n    }")), new RegExp("proxy_pass \\$relay" + p + "\\$is_args\\$args;"), p);
  }
  for (const p of ["export", "drop", "debug"]) assert.doesNotMatch(ngx, new RegExp("^\\s*location [^{\\n]*" + p, "m"), p);
  assert.doesNotMatch(ngx, /@relay/);
});

test("nginx upgrades /room", () => {
  const room = ngx.slice(ngx.indexOf("location = /room {"));
  assert.match(room, /proxy_set_header Upgrade \$http_upgrade;/);
  assert.match(room, /proxy_set_header Connection "upgrade";/);
  assert.match(room, /proxy_http_version 1\.1;/);
});

test("static files: no request limit, revalidated (no-cache), else 404", () => {
  const head = ngx.slice(ngx.indexOf("listen 443"), ngx.indexOf("location"));
  assert.doesNotMatch(head, /limit_req /, "no server-level limit_req");
  assert.doesNotMatch(ngx, /no-store/);
  const stat = ngx.slice(ngx.indexOf("location = / {"));
  assert.match(stat, /try_files \/index\.html =404;/);
  assert.match(stat, /location \/ \{\s*try_files \$uri =404;\s*expires epoch;/);
  for (const p of ALLOW) {
    const b = ngx.slice(ngx.indexOf("location = " + p + " {"));
    assert.match(b.slice(0, b.indexOf("\n    }")), /limit_req zone=http burst=\$\{BURST_HTTP\} nodelay;/, p);
  }
});

test("nginx's own numbers come from limits.env", () => {
  assert.match(ngx, /ssl_session_cache shared:SSL:\$\{SSL_CACHE\};/);
  assert.match(ngx, /resolver 127\.0\.0\.11 valid=\$\{RESOLVER_VALID\};/);
  assert.match(limits, /^SSL_CACHE=\S+$/m);
  assert.match(limits, /^RESOLVER_VALID=\S+$/m);
});

test("compose: the relay's data file defaults to the data volume", () => {
  assert.match(service("relay"), /PAC_DATA: \$\{PAC_DATA:-\/data\/world\.json\}/);
});

test("nginx overwrites X-Forwarded-For with the client address", () => {
  const sets = ngx.match(/proxy_set_header X-Forwarded-For [^;]+;/g) || [];
  assert.ok(sets.length >= 1);
  for (const s of sets) assert.equal(s, "proxy_set_header X-Forwarded-For $remote_addr;");
  assert.doesNotMatch(ngx, /proxy_add_x_forwarded_for/);
});

test("nginx serves the page from the site volume", () => {
  assert.match(ngx, /root \/srv\/site\/www;/);
  assert.match(y, /site:\/srv\/site:ro/);
});

test("the relay reads PAC_ADMIN_PASS through secretOf and PAC_TRUST_PROXY", () => {
  assert.match(relaySrc, /secretOf\(process\.env, "PAC_ADMIN_PASS", fs\) \|\| ""/);
  assert.match(relaySrc, /trustProxy: process\.env\.PAC_TRUST_PROXY === "1"/);
  assert.ok(relaySrc.split("\n").length <= 300);
});

test("firestore.rules denies all", () => {
  assert.match(rules, /rules_version = '2';/);
  assert.match(rules, /allow read, write: if false/);
});

test(".gitignore covers deploy/.env and deploy/secrets/", () => {
  const gi = read(".gitignore").split("\n").map((l) => l.trim());
  assert.ok(gi.includes("deploy/.env"));
  assert.ok(gi.includes("deploy/secrets/"));
});

test("docs/server.md has the one command and firebase auth:export", () => {
  assert.ok(docs.includes("docker compose -f deploy/compose.prod.yml --env-file deploy/.env up -d"));
  assert.ok(docs.includes("firebase auth:export accounts.json --format=json --project <id>"));
  for (const s of ["cp deploy/.env.example deploy/.env", "deploy/secrets/",
                   "firebase deploy --only firestore:rules", "PAC_DATA", "80", "443"]) {
    assert.ok(docs.includes(s), s);
  }
});

test("players-admin T12: admin e-mail from .env only; the geo volume is read-only for the relay", () => {
  const relay = service("relay"), b = service("backup");
  assert.match(relay, /PAC_ADMIN_EMAIL: \$\{PAC_ADMIN_EMAIL:-\}/);
  assert.match(envEx, /^# PAC_ADMIN_EMAIL=$/m, "commented, no value");
  assert.doesNotMatch(envEx, /^PAC_ADMIN_EMAIL=/m);
  for (const s of [relay, b]) assert.match(s, /PAC_GEO_DB: \/geo\/dbip-city-lite\.mmdb/);
  assert.match(relay, /- geo:\/geo:ro/);
  assert.match(b, /- geo:\/geo\n/);
  assert.match(b, /- \.\/geo-update\.sh:\/geo-update\.sh:ro/);
  assert.doesNotMatch(b, /- data:/, "the backup never gets the world's volume");
  assert.match(y, /\nvolumes:\n[\s\S]*\n  geo:\n/);
  assert.match(docker, /mkdir -p [^\n]*\/geo && chown node:node [^\n]*\/geo/);
  assert.match(backup, /sh \/geo-update\.sh \|\| true/);
});
