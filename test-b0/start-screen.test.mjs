// start-screen: owner 2027-01-01 — on the first load the empty maze frame showed before the start
// screen. The rule for busy buttons took the start screen out of its place; its picture is the poster.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { setLang, t } from "../src/lang/index.js";
import { createView } from "../src/app/lobby/view.js";
const require = createRequire(import.meta.url);
const { stampPage } = require("../server/http/stamps.cjs");
const { STATIC_STAMP, MIME } = require("../server/config/relay-limits.cjs");

const root = new URL("../", import.meta.url);
const page = readFileSync(new URL("index.html", root), "utf8");
const css = page.slice(page.indexOf("<style>"), page.indexOf("</style>"));
const screen = /<div id="preload".*<\/div>/.exec(page)[0];

test("a busy rule never speaks of every busy element (the start screen is one)", () => {
  assert.doesNotMatch(css, /(^|[\s,{}])\[aria-busy="true"\]/);
  assert.match(css, /:where\(button\)\[aria-busy="true"\]\{/);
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

// owner 2027-01-01: the poster stays when the loading ends, and the menu's box comes where the loader's was
test("the menu stands on the same poster page, with the same picture", () => {
  const menu = /<div id="menu".*<\/div>/.exec(page)[0], src = (s) => /<img class="poster-art" src="([^"]+)"/.exec(s)[1];
  for (const s of [menu, screen]) assert.match(s, /^<div id="\w+" class="[^"]*\bposter-page\b/);
  assert.equal(src(menu), src(screen));
});

test("the light on the poster's line is on every page with the poster", () => {   // owner 2027-01-02
  const pages = page.match(/<div id="\w+" class="[^"]*\bposter-page\b.*<\/div>/g);
  assert.equal(pages.length, 3);
  for (const p of pages) assert.match(p, /class="poster-art" src="[^"]+poster\.webp"[^>]*><span class="poster-art poster-light"><img class="poster-glint" src="media\/start\/glint\.svg"[^>]*><img class="poster-glint" src="media\/start\/glint-police\.svg"/);
});

test("drawing the menu puts its panel beside the poster, and again in the same place", () => {
  const made = [];
  const panel = () => { const p = { querySelector: () => ({}), replaceWith(n){ kids[kids.indexOf(p)] = n; } }; made.push(p); return p; };
  const kids = ["poster"];
  const view = createView({ ownerDocument: { getElementById: () => ({ content: { firstElementChild: { cloneNode: panel } } }) },
    querySelector: (s) => (s === ".panel" && kids[1]) || null, append: (n) => kids.push(n), addEventListener(){} }, {});
  const texts = { title: "T", hint: "H", nick: "", close: "C" };
  view.draw(texts, []); assert.deepEqual(kids, ["poster", made[0]]);
  view.draw(texts, []); assert.equal(kids.length, 2); assert.equal(kids[1], made[1]);
});

test("the menu's one big button says PLAY", () => { setLang("en"); assert.equal(t("lobby.enter"), "PLAY"); });

// the mask on the picture makes it a layer of its own: without an order it covered the PLAY button
test("the box is always above the picture", () => {
  assert.match(css, /\.poster-page>\*\{[^}]*z-index:1/);
  assert.match(css, /\.poster-page>\.poster-art\{[^}]*z-index:0/);
});

// owner 2027-01-01: the woman on the poster looks to her side of the page, so the box stands there
test("on a wide screen the box is left of the poster", () => {
  const wide = /@media \(min-aspect-ratio:1\/1\)\{\s*\.poster-page\{[\s\S]*?\n  \}/.exec(css)[0];
  assert.match(wide, /\.poster-page>\*\{grid-area:1\/1\}/);
  assert.match(wide, /\.poster-page>\.poster-art\{grid-area:1\/2;/);
});

// owner 2027-01-01: the wait for the maze itself was an empty frame; now the poster, LOADING and a light on its line
const wait = /<div id="mazeWait".*<\/div>/.exec(page)[0];
test("the maze's wait is the poster page again: hidden at first, the same picture, its word in English", () => {
  assert.match(wait, /^<div id="mazeWait" class="preload poster-page gone" role="status"/);
  assert.equal(/<img class="poster-art" src="([^"]+)"/.exec(wait)[1], /<img class="poster-art" src="([^"]+)"/.exec(screen)[1]);
  setLang("en"); assert.ok(wait.includes(`data-t="wait.maze">${t("wait.maze")}<`));
});

test("the light is as big as the picture, so it stays on the line however the picture is cut", () => {
  const size = (s) => /width="(\d+)" height="(\d+)"/.exec(s).slice(1).join("x");
  const [art, ...glints] = wait.match(/<img[^>]*>/g); assert.equal(glints.length, 2);
  for (const glint of glints) {
  const file = /src="([^"]+)"/.exec(glint)[1];
  assert.match(glint, /class="poster-glint"/);
  assert.equal(size(glint), size(art)); assert.equal(size(readFileSync(new URL(file, root), "utf8")), size(art));
  }
  assert.equal(MIME[".svg"], "image/svg+xml");
});

test("showing it is at once (only the going fades), and it moves only for who did not ask for less motion", () => {
  assert.doesNotMatch(/\.preload\{[^}]*\}/.exec(css)[0], /transition/);
  const calm = css.replace(/@media \(prefers-reduced-motion:no-preference\)\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  assert.doesNotMatch(calm, /animation:(wait|poster)-/); assert.match(css, /animation:wait-pulse/); assert.match(css, /animation:poster-glint/);
});
