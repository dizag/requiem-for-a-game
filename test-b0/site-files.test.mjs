// site-files.test.mjs — final fix wave M2: the prod `site` service copies an
// explicit list into the site volume — index.html, admin.html, the scripts
// they load, src/ (every module they import is under it), mazes/ (the page
// fetches its maps there) — never /app/*.js (the relay, its tools and tests).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const y = read("deploy/compose.prod.yml");
const cmd = (y.match(/\n  site:\n[\s\S]*?command: (\[.*\])/) || [])[1];
const PAGES = ["index.html", "admin.html"];

test("the site command is an explicit list, no /app wildcard", () => {
  assert.ok(cmd, "a site command");
  assert.doesNotMatch(cmd, /\/app\/\*/);
  for (const f of [...PAGES, "/app/src", "/app/mazes", "/app/media/start"]) assert.ok(cmd.includes(f), f);
});

test("every local file the two pages load is under the list", () => {
  const listed = (f) => PAGES.includes(f) || /^(src|mazes|media\/start)\//.test(f);
  for (const page of PAGES) {
    const refs = [...read(page).matchAll(/(?:src|href)="([^"#?]+)"/g)].map((m) => m[1])
      .filter((r) => !/^[a-z]+:|^\/\//.test(r));
    assert.ok(refs.length > 0, page + " loads something");
    for (const r of refs) {
      assert.ok(listed(r.replace(/^\.?\//, "")), page + " loads " + r + ", not copied");
      assert.ok(fs.existsSync(path.join(ROOT, r)), r + " exists");
    }
  }
});

// (the ?plugins= test plugins are a built path under test-b0/, which the
// relay image never holds: .dockerignore)
test("the page modules import only files under src/", () => {
  // a bare name is allowed only when index.html's import map names it
  // (three, three/addons/ from jsdelivr)
  const map = JSON.parse(read("index.html").match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]).imports;
  const mapped = (s) => Object.keys(map).some((k) => (k.endsWith("/") ? s.startsWith(k) : s === k));
  const seen = new Set();
  const q = ["src/app/warm.js", "src/app/main.js", "src/harness/pac.js", "src/app/admin/main.js"];
  const re = /^\s*(?:import|export)[^"'`;]*?from\s*["']([^"']+)["']|^\s*import\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/gm;
  while (q.length) {
    const f = q.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    assert.ok(f.startsWith("src/"), f + " is outside src/");
    for (const m of read(f).matchAll(re)) {
      const s = m[1] || m[2] || m[3];
      if (mapped(s)) continue;
      assert.ok(s.startsWith("."), f + " imports " + s);
      q.push(path.posix.normalize(path.posix.join(path.posix.dirname(f), s)));
    }
  }
  assert.ok(seen.size > 10);
});
