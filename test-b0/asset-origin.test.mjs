// test-b0/asset-origin.test.mjs — the heavy files named at another host (server/http/asset-origin.cjs)
// and the site export that uses it (server/http/site-export.cjs mapEntries).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { remoteAssets, assetSource, assetsConf } = require("../server/http/asset-origin.cjs");
const { exportSite } = require("../server/http/site-export.cjs");

const BASE = "https://user.github.io/repo";
const ENTRIES = [["/src/main.js", "/src/main.0123456789.js"], ["/media/city/a/b.glb", "/media/city/a/b.abcdef0123.glb"]];

test("no base: the entries as they are", () => {
  assert.deepEqual(remoteAssets(ENTRIES, { base: "", dirs: ["media/city"] }), ENTRIES);
});

test("files under the dirs go to the base with the content hash; the rest stays", () => {
  const out = remoteAssets(ENTRIES, { base: BASE + "/", dirs: ["media/city"] });
  assert.deepEqual(out[0], ENTRIES[0]);
  assert.deepEqual(out[1], ["/media/city/a/b.glb", BASE + "/media/city/a/b.glb?v=abcdef0123"]);
});

test("a dir name only matches whole segments", () => {
  const e = [["/media/cityx/c.glb", "/media/cityx/c.abcdef0123.glb"]];
  assert.deepEqual(remoteAssets(e, { base: BASE, dirs: ["media/city"] }), e);
});

test("the CSP source is the host only, https only, empty without base", () => {
  assert.equal(assetSource(BASE), "https://user.github.io");
  assert.equal(assetSource(""), "");
  assert.throws(() => assetSource("http://user.github.io/repo"));
  assert.equal(assetsConf(BASE), 'set $csp_assets "https://user.github.io";\n');
  assert.equal(assetsConf(""), 'set $csp_assets "";\n');
});

test("export: the page's import map names the models at the base, the code stays local", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "asset-origin-"));
  fs.mkdirSync(path.join(root, "src"));
  fs.mkdirSync(path.join(root, "media/city/k"), { recursive: true });
  fs.writeFileSync(path.join(root, "src/main.js"), "export const a = 1;\n");
  fs.writeFileSync(path.join(root, "media/city/k/house.glb"), "glb");
  fs.writeFileSync(path.join(root, "index.html"), '<html><head></head><body><script type="module" src="src/main.js"></script></body></html>');
  const cfg = { dirs: ["src", "media/city"], exts: [".js", ".glb"], len: 10 };
  exportSite({ fs, root, pages: ["index.html"], cfg, mapEntries: (e) => remoteAssets(e, { base: BASE, dirs: ["media/city"] }) });
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  assert.match(html, /"\/media\/city\/k\/house\.glb":"https:\/\/user\.github\.io\/repo\/media\/city\/k\/house\.glb\?v=[0-9a-f]{10}"/);
  assert.match(html, /"\/src\/main\.js":"\/src\/main\.[0-9a-f]{10}\.js"/);
  assert.match(html, /src="\/src\/main\.[0-9a-f]{10}\.js"/);
});
