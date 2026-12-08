// tempo-show.test.mjs — maze tempo Task 9: what everyone sees of a maze's
// tempo. The countdown line in the maze (src/adapters/hud-dom/tempo.js,
// from view.plugins.tempo), the badge on the world map (mapModel cells'
// tempo and the painter) and the line in the portal's dialog.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { tempoLine, createTempoHud } from "../src/adapters/hud-dom/tempo.js";
import { mapModel } from "../src/app/worldmap/model.js";
import { paintWorldMap } from "../src/adapters/render-canvas2d/world-map.js";
import { choiceOf } from "../src/app/portal/model.js";
import { loadAssets } from "../src/adapters/assets-pixelnight/theme.js";
import { setLang, t } from "../src/lang/index.js";

test("the countdown line: seconds round up; shown to everyone in the maze", () => {
  assert.deepEqual(tempoLine({ pct: 100, next: { pct: 120, left: 100 } }), { key: "tempo.countdown", args: { pct: 120, n: 5 } });
  assert.deepEqual(tempoLine({ pct: 100, next: { pct: 120, left: 1 } }), { key: "tempo.countdown", args: { pct: 120, n: 1 } });
  assert.deepEqual(tempoLine({ pct: 100, next: { pct: 120, left: 21 } }), { key: "tempo.countdown", args: { pct: 120, n: 2 } });
  assert.deepEqual(tempoLine({ pct: 120, next: null }), { key: "tempo.now", args: { pct: 120 } });
  assert.deepEqual(tempoLine({ pct: 120, next: { pct: 100, left: 40 } }), { key: "tempo.countdown", args: { pct: 100, n: 2 } });
  assert.equal(tempoLine({ pct: 100, next: null }), null);
  assert.equal(tempoLine(undefined), null);     // classic: no plugins.tempo
  assert.equal(tempoLine(null), null);
});

test("the HUD line hides at 100 % and with no element", () => {
  setLang("en");
  const el = { hidden: true, textContent: "" };
  const h = createTempoHud(el);
  h.update({ plugins: { tempo: { pct: 100, next: { pct: 120, left: 100 } } } });
  assert.equal(el.hidden, false);
  assert.equal(el.textContent, "Tempo 120% in 5 s");
  h.update({ plugins: { tempo: { pct: 120, next: null } } });
  assert.equal(el.textContent, "Tempo 120%");
  h.update({ plugins: { tempo: { pct: 100, next: null } } });
  assert.equal(el.hidden, true);
  assert.equal(el.textContent, "");
  h.update({ plugins: {} });
  assert.equal(el.hidden, true);
  h.update({});
  assert.equal(el.hidden, true);
  assert.doesNotThrow(() => createTempoHud(null).update({ plugins: { tempo: { pct: 120, next: null } } }));
});

test("map cells: a badge only off 100", () => {
  const m = mapModel({ here: null, squares: [{ x: 0, y: 0, whose: "mine", tempo: 120 }, { x: 1, y: 0, whose: "foreign", tempo: 100 },
                                             { x: 2, y: 0, whose: "empty" }, { x: 4, y: 0, whose: "empty", tempo: "120" }], fog: [{ x: 3, y: 0 }] });
  assert.deepEqual(m.cells.map((c) => c.tempo), [120, null, null, null, null]);
});

// owner 2026-12-06: the normal speed is 160; a square says its normal
// ("normal") and the badge shows only off it (no "normal": off 100)
test("map cells: the badge is off the square's own normal", () => {
  const m = mapModel({ here: null, squares: [{ x: 0, y: 0, whose: "mine", tempo: 160, normal: 160 },
                                             { x: 1, y: 0, whose: "foreign", tempo: 192, normal: 160 },
                                             { x: 2, y: 0, whose: "foreign", tempo: 100, normal: 160 },
                                             { x: 3, y: 0, whose: "foreign", tempo: 160, normal: "x" }], fog: [] });
  assert.deepEqual(m.cells.map((c) => c.tempo), [null, 192, 100, 160]);
});

function fakeCtx(){
  const calls = [];
  const rec = (name) => (...a) => calls.push([name, ...a]);
  return { calls, fillStyle: "", strokeStyle: "", lineWidth: 1, font: "", textAlign: "", textBaseline: "",
           fillRect: rec("fillRect"), strokeRect: rec("strokeRect"), clearRect: rec("clearRect"),
           beginPath: rec("beginPath"), arc: rec("arc"), fill: rec("fill"), stroke: rec("stroke"),
           lineTo: rec("lineTo"), closePath: rec("closePath"), fillText: rec("fillText"), strokeText: rec("strokeText"),
           // an owner's emblem (emblems.js) draws a path of its own
           save: rec("save"), restore: rec("restore"), translate: rec("translate"), moveTo: rec("moveTo"),
           quadraticCurveTo: rec("quadraticCurveTo"), bezierCurveTo: rec("bezierCurveTo"), rect: rec("rect") };
}

test("the painter writes the badge text on a 120 square and nothing on a 100 one", () => {
  setLang("en");
  const palette = loadAssets().get("worldmap");
  const ctx = fakeCtx();
  const m = mapModel({ here: null, squares: [{ x: 0, y: 0, whose: "mine", tempo: 100 }, { x: 1, y: 0, whose: "foreign", tempo: 120 }], fog: [] });
  paintWorldMap(ctx, m, { cellPx: 40, palette, tempoText: (pct) => t("map.tempo", { pct }) });
  // the maze numbers (bare figures, top-right) are not the badge
  const texts = ctx.calls.filter((c) => c[0] === "fillText" && !/^\d+$/.test(c[1]));
  assert.equal(texts.length, 1);
  assert.equal(texts[0][1], t("map.tempo", { pct: 120 }));
  assert.ok(texts[0][2] >= 40 && texts[0][2] < 60, "in the second square's left part");
  assert.ok(texts[0][3] >= 0 && texts[0][3] < 20, "in its top part");
});

test("the portal shows the tempo line only off 100", () => {
  assert.deepEqual(choiceOf({ whose: "foreign", label: "A", fee: 100, def: 0, held: 1, tempo: 120 }).stats.tempo, { key: "portal.stats.tempo", args: { pct: 120 } });
  assert.equal("tempo" in choiceOf({ whose: "foreign", label: "A", fee: 100, def: 0, held: 1, tempo: 100 }).stats, false);
  assert.equal("tempo" in choiceOf({ whose: "foreign", label: "A", fee: 100, def: 0, held: 1 }).stats, false);
  // an answer without the owner's stats still shows a tempo off 100, alone
  assert.deepEqual(choiceOf({ whose: "foreign", label: "A", fee: 100, tempo: 80 }).stats, { tempo: { key: "portal.stats.tempo", args: { pct: 80 } } });
  assert.equal("stats" in choiceOf({ whose: "foreign", label: "A", fee: 100, tempo: 100 }), false);
});

test("the four keys exist in en and bg; the page has the line and the stat", () => {
  const KEYS = ["tempo.countdown", "tempo.now", "map.tempo", "portal.stats.tempo"];
  for (const lang of ["en", "bg"]){
    setLang(lang);
    for (const k of KEYS) assert.notEqual(t(k, { pct: 120, n: 5 }), k, lang + " " + k);
    assert.ok(t("map.tempo", { pct: 120 }).includes("120%"));
  }
  setLang("en");
  assert.equal(t("tempo.countdown", { pct: 120, n: 5 }), "Tempo 120% in 5 s");
  assert.equal(t("portal.stats.tempo", { pct: 120 }), "Tempo: ⚡120%");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  // owner 2026-12-08: the tempo line went into the event log (hud-log.js)
  assert.doesNotMatch(html, /id="hudTempoLine"/);
  const tpl = html.slice(html.indexOf('id="tpl-portal"'), html.indexOf('id="tpl-portal-pay"'));
  assert.match(tpl, /data-stat="held"><\/div><div class="portal-tempo" data-stat="tempo">/);
});
