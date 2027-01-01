// start-screen: owner 2027-01-01 — on the first load the empty maze frame showed before the start
// screen. The rule for busy buttons took the start screen out of its place; its picture is the poster.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setLang, t } from "../src/lang/index.js";
const require = createRequire(import.meta.url);
const { stampPage } = require("../server/http/stamps.cjs");
const { STATIC_STAMP } = require("../server/config/relay-limits.cjs");

const root = new URL("../", import.meta.url);
const page = readFileSync(new URL("index.html", root), "utf8");
const css = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
const screen = /<div id="preload".*<\/div>/.exec(page)[0];

test("a busy rule never speaks of every busy element (the start screen is one)", () => {
  assert.doesNotMatch(css, /(^|[\s,{}])\[aria-busy="true"\]/);
  assert.match(css, /:where\(button,\.stage-wait\)\[aria-busy="true"\]\{/);
  assert.match(css, /\.preload\{position:fixed;inset:0/);
});

test("the start screen is the first element of the page's body", () => {
  const body = page.slice(page.indexOf("<body>") + 6).replace(/<!--[\s\S]*?-->/g, "").trim();
  assert.ok(body.startsWith('<div id="preload"'));
});

test("its texts are in the page before the code comes, the same as the English ones", () => {
  setLang("en");
  for (const k of ["load.title", "load.note"]) assert.ok(screen.includes(`data-t="${k}">${t(k)}<`), k);
});

test("its picture is asked for first, is there, and goes out under a stamped name", () => {
  const img = /<img[^>]*>/.exec(screen)[0], src = /src="([^"]+)"/.exec(img)[1];
  assert.match(img, /fetchpriority="high"/); assert.doesNotMatch(img, /loading="lazy"/);
  assert.ok(existsSync(new URL(src, root)));
  assert.ok(STATIC_STAMP.dirs.some((d) => src.startsWith(d + "/")));
  const out = stampPage("<head></head>" + img, new Map([["/" + src, "/p.aaaaaaaaaa.webp"]]));
  assert.ok(out.includes('src="/p.aaaaaaaaaa.webp"'));
});

test("the live site gets the picture's folder", () => {
  assert.match(readFileSync(new URL("deploy/compose.prod.yml", root), "utf8"), /cp -r [^&]*\/app\/media\/start[^&]* \/site\/www\/media\//);
});

test("no script file holds back the first paint, and the early socket still runs before the game", () => {
  const files = [...page.matchAll(/<script\b[^>]*\bsrc="[^"]+"[^>]*>/g)].map((m) => m[0]);
  for (const s of files) { assert.match(s, /\bdefer\b|type="module"/); assert.doesNotMatch(s, /\basync\b/); }
  assert.ok(files.findIndex((s) => s.includes("app/warm.js")) < files.findIndex((s) => s.includes("app/main.js")));
});
