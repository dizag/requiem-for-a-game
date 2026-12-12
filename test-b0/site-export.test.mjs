// test-b0/site-export.test.mjs — the production site export (server/http/site-export.cjs):
// stamped hard links, the pages' import maps, and the CSP hashes of their inline scripts.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { exportSite, inlineHashes, cspConf } = require("../server/http/site-export.cjs");

const CFG = { dirs: ["src"], exts: [".js"], len: 10 };

function site() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "site-export-"));
  fs.mkdirSync(path.join(root, "src"));
  fs.writeFileSync(path.join(root, "src/main.js"), "export const a = 1;\n");
  fs.writeFileSync(path.join(root, "index.html"),
    '<html><head><script type="importmap">{"imports":{"three":"https://cdn.example/three.js"}}</script></head>' +
    '<body><script type="module" src="src/main.js"></script></body></html>');
  fs.writeFileSync(path.join(root, "admin.html"), "<html><head></head><body></body></html>");
  return root;
}

test("every stamped name is a hard link to its file", () => {
  const root = site();
  const out = exportSite({ fs, root, pages: ["index.html"], cfg: CFG });
  const stamped = fs.readdirSync(path.join(root, "src")).find((n) => /^main\.[0-9a-f]{10}\.js$/.test(n));
  assert.equal(out.stamped, 1);
  assert.ok(stamped);
  assert.equal(fs.statSync(path.join(root, "src", stamped)).ino, fs.statSync(path.join(root, "src/main.js")).ino);
});

test("pages get the stamped import map and script src; the third-party map entry stays", () => {
  const root = site();
  exportSite({ fs, root, pages: ["index.html", "admin.html", "missing.html"], cfg: CFG });
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(html, /"\/src\/main\.js":"\/src\/main\.[0-9a-f]{10}\.js"/);
  assert.match(html, /"three":"https:\/\/cdn\.example\/three\.js"/);
  assert.match(html, /src="\/src\/main\.[0-9a-f]{10}\.js"/);
  assert.match(fs.readFileSync(path.join(root, "admin.html"), "utf8"), /<script type="importmap">/);
});

test("the CSP sources are the sha256 of each inline script as served", () => {
  const root = site();
  const out = exportSite({ fs, root, pages: ["index.html", "admin.html"], cfg: CFG });
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const map = /<script type="importmap">([\s\S]*?)<\/script>/.exec(html)[1];
  const want = "'sha256-" + crypto.createHash("sha256").update(map, "utf8").digest("base64") + "'";
  assert.ok(out.sources.includes(want));
  assert.equal(out.sources.length, 2);
});

test("external scripts carry no hash; the nginx include sets one variable", () => {
  assert.deepEqual(inlineHashes('<script src="a.js"></script><script type="module" src="b.js"></script>'), []);
  assert.equal(cspConf(["'sha256-a'", "'sha256-b'"]), "set $csp_inline \"'sha256-a' 'sha256-b'\";\n");
});

test("a second run over the same tree is idempotent", () => {
  const root = site();
  const a = exportSite({ fs, root, pages: ["index.html"], cfg: CFG });
  const b = exportSite({ fs, root, pages: ["index.html"], cfg: CFG });
  assert.deepEqual(a.sources, b.sources);
});
