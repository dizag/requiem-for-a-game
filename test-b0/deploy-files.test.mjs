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
  const allowed = /(gstatic|googleapis|google|firebaseapp)\.com$/;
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

test("nginx blocks /export /drop /debug and upgrades /room", () => {
  assert.match(ngx, /location ~ \^\/\+\(export\|drop\|debug\)\/\*\$ \{\s*return 404;\s*\}/);
  const room = ngx.slice(ngx.indexOf("location = /room"));
  assert.match(room, /proxy_set_header Upgrade \$http_upgrade;/);
  assert.match(room, /proxy_set_header Connection "upgrade";/);
  assert.match(room, /proxy_http_version 1\.1;/);
});

test("nginx overwrites X-Forwarded-For with the client address", () => {
  const sets = ngx.match(/proxy_set_header X-Forwarded-For [^;]+;/g) || [];
  assert.ok(sets.length >= 1);
  for (const s of sets) assert.equal(s, "proxy_set_header X-Forwarded-For $remote_addr;");
  assert.doesNotMatch(ngx, /proxy_add_x_forwarded_for/);
});

test("nginx serves the page from the site volume and proxies the rest", () => {
  assert.match(ngx, /root \/srv\/site;/);
  assert.match(ngx, /try_files \/pacman-scroll-maze\.html @relay;/);
  assert.match(ngx, /try_files \$uri @relay;/);
  assert.match(ngx, /location = \/ident/);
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
