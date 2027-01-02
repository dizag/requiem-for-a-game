// the ship's own page (showcase/ship): everything it loads is published with it, and its words are all there
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { TEXT } from "../showcase/ship/lang-en.js";
import { PLAYER_PAL } from "../src/core/sim/palette.js";
import { CITY_3D } from "../src/config/city-3d.js";

const ROOT = new URL("../", import.meta.url).pathname;
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const workflow = read(".github/workflows/assets-pages.yml");
const copied = /cp -r --parents (.+) _pages\//.exec(workflow)[1].split(" ");
const watched = JSON.parse(/paths: (\[.+\])/.exec(workflow)[1]).map((p) => p.replace("/**", ""));
const under = (roots, p) => roots.some((r) => p === r || p.startsWith(r + "/"));

function modulesFrom(entry, seen = new Set()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  for (const [, to] of read(entry).matchAll(/(?:from|import)\s+"(\.[^"]+)"/g)) modulesFrom(normalize(join(dirname(entry), to)), seen);
  return seen;
}

test("every module the page loads is copied to the site, and a change in it publishes the page again", () => {
  const all = [...modulesFrom("showcase/ship/ship-page.js")];
  assert.ok(all.length > 6);
  for (const p of all) {
    assert.ok(under(copied, p), `${p} is not copied`);
    assert.ok(under(watched, p), `${p} does not start the publishing`);
  }
});

test("the ship's model is among the published files", () => {
  assert.ok(CITY_3D.hero.boatUrl.startsWith("media/city/"));
  assert.ok(existsSync(join(ROOT, CITY_3D.hero.boatUrl)));
  assert.match(workflow, /cp -r media\/city _pages\/media\//);
});

test("every word on the page is in the lang file, and every player colour has a name", () => {
  for (const [, key] of read("showcase/ship/index.html").matchAll(/data-text="(\w+)"/g)) assert.equal(typeof TEXT[key], "string", key);
  assert.equal(TEXT.colourNames.length, PLAYER_PAL.length);
});
