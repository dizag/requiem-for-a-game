// stamps.test.mjs — owner 2026-12-12: file names carry a fingerprint of their content (cache)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { SiteStamps, stampPage } = require("../server/http/stamps.cjs");
const { HttpRoutes } = require("../server/http/routes.cjs");
import { stampedUrl } from "../src/adapters/render-three-city/stamped-url.js";

const CFG = { dirs: ["src", "models"], exts: [".js", ".glb"], len: 10 };
function site(files){
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "stamps-"));
  for (const [f, body] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); fs.writeFileSync(path.join(root, f), body); }
  return root;
}

test("a file's stamp follows its content; a changed file gets a new name", () => {
  const a = new SiteStamps({ fs, root: site({ "src/a.js": "one", "src/b.txt": "x" }), cfg: CFG });
  const b = new SiteStamps({ fs, root: site({ "src/a.js": "two" }), cfg: CFG });
  assert.match(a.stampedOf("/src/a.js"), /^\/src\/a\.[0-9a-f]{10}\.js$/);
  assert.notEqual(a.stampedOf("/src/a.js"), b.stampedOf("/src/a.js"));
  assert.equal(a.stampedOf("/src/b.txt"), null);
  assert.equal(a.plainOf("/src/a.0123456789.js"), "/src/a.js");
  assert.equal(a.plainOf("/src/a.js"), null);
});

test("the page carries the list in its import map and its scripts are stamped", () => {
  const to = new Map([["/src/app/main.js", "/src/app/main.aaaaaaaaaa.js"]]);
  const html = '<head><script type="importmap">{ "imports": { "three": "https://cdn/x.js" } }</script>' +
               '<script type="module" src="src/app/main.js"></script><script src="src/none.js"></script>';
  const out = stampPage(html, to);
  const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(out)[1]);
  assert.equal(map.imports["three"], "https://cdn/x.js");
  assert.equal(map.imports["/src/app/main.js"], "/src/app/main.aaaaaaaaaa.js");
  assert.ok(out.includes('src="/src/app/main.aaaaaaaaaa.js"'));
  assert.ok(out.includes('src="src/none.js"'));
});

function get(routes, url){
  const res = { code: 0, head: {}, body: "", writeHead(c, h){ this.code = c; this.head = h || {}; }, end(b){ if (b) this.body += b; this.done(); },
                write(b){ this.body += b; }, on(){ return this; }, once(){ return this; }, emit(){}, removeListener(){} };
  return new Promise((ok) => { res.done = () => ok(res);
    const req = { url, method: "GET", headers: {}, socket: { remoteAddress: "1.1.1.1" } };
    routes.handle(req, res);
    if (res.code && !res.head["Content-Length"] && res.code !== 200) ok(res); });
}

test("the relay: a stamped name is kept a year, the page is asked anew, an old stamp gets today's file", async () => {
  const root = site({ "index.html": '<head><script type="module" src="src/m.js"></script>', "src/m.js": "export{}" });
  const routes = new HttpRoutes({ root, fs, mime: { ".html": "text/html", ".js": "text/javascript" }, stamp: true });
  const page = await get(routes, "/");
  assert.equal(page.head["Cache-Control"], "no-cache");
  const name = /src="(\/src\/m\.[0-9a-f]{10}\.js)"/.exec(page.body)[1];
  assert.ok(page.body.includes('"/src/m.js":"' + name + '"'));
  const kept = await new Promise((ok) => { const res = { writeHead(c, h){ this.code = c; this.head = h; ok(this); }, on(){ return this; }, once(){ return this; }, emit(){}, end(){}, write(){ return true; }, removeListener(){} };
    routes.handle({ url: name, method: "GET", headers: {}, socket: {} }, res); });
  assert.equal(kept.code, 200);
  assert.match(kept.head["Cache-Control"], /immutable/);
  const old = await new Promise((ok) => { const res = { writeHead(c, h){ this.code = c; this.head = h; ok(this); }, on(){ return this; }, once(){ return this; }, emit(){}, end(){}, write(){ return true; }, removeListener(){} };
    routes.handle({ url: "/src/m.0000000000.js", method: "GET", headers: {}, socket: {} }, res); });
  assert.equal(old.code, 200);
  assert.equal(old.head["Cache-Control"], "no-cache");
});

test("a model's url: the map's stamped name, or as it is", () => {
  const map = { "http://h/docs/m.glb": "http://h/docs/m.1234567890.glb" };
  const resolve = (u) => map[u] || u;
  assert.equal(stampedUrl("docs/m.glb", "http://h/index.html", resolve), "http://h/docs/m.1234567890.glb");
  assert.equal(stampedUrl("docs/x.glb", "http://h/index.html", resolve), "docs/x.glb");
  assert.equal(stampedUrl("docs/m.glb", "http://h/index.html", null), "docs/m.glb");
});
