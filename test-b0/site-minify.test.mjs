// test-b0/site-minify.test.mjs — the code of the production site without comments (server/http/site-minify.cjs,
// tools/export-site.cjs with esbuild), stamped by what the browser gets.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { minifyTree } = require("../server/http/site-minify.cjs");
const REPO = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "site-minify-"));

test("only the files of the dirs with the exts go through transform", () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, "src/a"), { recursive: true });
  fs.mkdirSync(path.join(root, "media"));
  fs.writeFileSync(path.join(root, "src/a/x.js"), "// c\nx");
  fs.writeFileSync(path.join(root, "src/a/y.json"), "{ }");
  fs.writeFileSync(path.join(root, "media/z.js"), "// keep");
  const seen = [];
  const r = minifyTree({ fs, root, dirs: ["src", "missing"], exts: [".js"], transform: (c, f) => { seen.push(f); return "X"; } });
  assert.deepEqual(seen, [path.join("src", "a", "x.js")]);
  assert.deepEqual(r, { files: 1, before: 6, after: 1 });
  assert.equal(fs.readFileSync(path.join(root, "src/a/x.js"), "utf8"), "X");
  assert.equal(fs.readFileSync(path.join(root, "src/a/y.json"), "utf8"), "{ }");
  assert.equal(fs.readFileSync(path.join(root, "media/z.js"), "utf8"), "// keep");
});

test("export-site on the real src: smaller, on one line, every module still parses, stamps match", () => {
  const root = tmp(), conf = path.join(root, "csp.conf");
  fs.cpSync(path.join(REPO, "src"), path.join(root, "src"), { recursive: true });
  for (const p of ["index.html", "admin.html", "clans.html"]) fs.copyFileSync(path.join(REPO, p), path.join(root, p));
  const log = execFileSync(process.execPath, [path.join(REPO, "tools/export-site.cjs"), root, conf], { encoding: "utf8" });
  const m = /(\d+) js minified (\d+) -> (\d+) KB/.exec(log);
  assert.ok(m && +m[1] > 400 && +m[3] < +m[2] * 0.7, log);
  const esbuild = require("esbuild");
  const files = fs.readdirSync(path.join(root, "src"), { recursive: true }).filter((f) => /\.js$/.test(f) && !/\.[0-9a-f]{10}\.js$/.test(f));
  for (const f of files) {
    const code = fs.readFileSync(path.join(root, "src", f), "utf8");
    assert.ok(code.split("\n").length < 20 || /`/.test(code), f);   // one line, unless a template text (a shader) keeps its own lines
    esbuild.transformSync(code, { loader: "js" });   // throws if the minified file does not parse
  }
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const [, plain, stamped] = /"(\/src\/app\/main\.js)":"(\/src\/app\/main\.[0-9a-f]{10}\.js)"/.exec(html);
  assert.equal(fs.readFileSync(path.join(root, stamped), "utf8"), fs.readFileSync(path.join(root, plain), "utf8"));
});
