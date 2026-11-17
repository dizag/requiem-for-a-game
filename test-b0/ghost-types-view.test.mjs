// ghost-types-view.test.mjs — ghost types Task 5: what the owner's panel
// and the canvas show of the new templates.
//  1. ghost-route / ghost-ambush viewData: their templated ghosts (the route,
//     the home) with show = extras.panelOpen; no entry when none is set.
//  2. their view.js (pure): the route as numbered points joined by lines,
//     the ambush home as a mark — only while show.
//  3. render-canvas2d: a ghost the View marks hidden is not drawn (screen,
//     minimap, near-ghost frame); a lurking ghost the viewer may see (the
//     owner) is drawn faded (globalAlpha < 1). The canvas notes the ghosts it
//     drew in dataset.ghosts ("ci" or "ci~" when faded) for the gates.
//  4. the new player texts exist in en and bg.
import { test } from "node:test";
import assert from "node:assert/strict";

const Core = await import("../src/core/index.js");
const { buildView } = await import("../src/core/view.js");
const { createCanvas2D } = await import("../src/adapters/render-canvas2d/render.js");
const { loadAssets, PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const routeView = await import("../src/plugins/ghost-route/view.js");
const ambushView = await import("../src/plugins/ghost-ambush/view.js");
const routePlugin = (await import("../src/plugins/ghost-route/index.js")).default;
const ambushPlugin = (await import("../src/plugins/ghost-ambush/index.js")).default;
const en = (await import("../src/lang/en.js")).default;
const bg = (await import("../src/lang/bg.js")).default;

function openCells(w, n){
  const out = [];
  for (let y = 0; y < w.ROWS && out.length < n; y++)
    for (let x = 0; x < w.COLS && out.length < n; x++)
      if (w.cell(x, y) && w.reach.has(y * w.COLS + x)) out.push([x, y]);
  return out;
}
function owned(seed, nHeroes){
  return Core.createWorld({ seed, mode: "conquest", owned: true, nHeroes: nHeroes || 1 });
}
function stubCtx(log){
  const props = {};
  return new Proxy({}, {
    get(_, k){
      if (k in props) return props[k];
      if (k === "createRadialGradient") return () => ({ addColorStop(){} });
      if (k === "measureText") return t => ({ width: String(t).length * 7 });
      return (...a) => { log.push([k, ...a]); };
    },
    set(_, k, v){ props[k] = v; log.push(["=" + String(k), v]); return true; },
  });
}

test("viewData: route and ambush entries carry their ghosts; show follows the panel; none -> no entry", () => {
  const w = owned(9);
  assert.equal(buildView(w, 0, {}).plugins["ghost-route"], undefined, "no route ghost: no entry");
  assert.equal(buildView(w, 0, {}).plugins["ghost-ambush"], undefined, "no ambush ghost: no entry");
  const cells = openCells(w, 4);
  const route = cells.slice(0, 3);
  assert.equal(w.applyCmd(0, { k: "tpl", ghost: 0, kind: "ghost.route", route,
                               onDetect: "passive", range: 3 }), true);
  assert.equal(w.applyCmd(0, { k: "tpl", ghost: 1, kind: "ghost.ambush", home: cells[3] }), true);
  const shut = buildView(w, 0, {});
  assert.deepEqual(shut.plugins["ghost-route"], { show: false, ghosts: [{ ghost: 0, ci: 0, route }] });
  assert.deepEqual(shut.plugins["ghost-ambush"], { show: false, ghosts: [{ ghost: 1, ci: 1, home: cells[3] }] });
  const open = buildView(w, 0, { panelOpen: true });
  assert.equal(open.plugins["ghost-route"].show, true);
  assert.equal(open.plugins["ghost-ambush"].show, true);
  assert.equal(routePlugin.view.endsWith("/ghost-route/view.js"), true);
  assert.equal(ambushPlugin.view.endsWith("/ghost-ambush/view.js"), true);
});

test("route view: numbered points joined by lines in the ghost's colour, only while show", () => {
  const theme = { cell: 10, ghost: ["#a00", "#0b0"] };
  const entry = show => ({ show, ghosts: [{ ghost: 1, ci: 1, route: [[1, 1], [4, 1], [4, 3]] }] });
  const shut = [];
  routeView.draw2d(stubCtx(shut), entry(false), theme);
  assert.equal(shut.length, 0, "nothing while the panel is shut");
  const log = [];
  routeView.draw2d(stubCtx(log), entry(true), theme);
  assert.ok(log.some(e => e[0] === "=strokeStyle" && e[1] === "#0b0"), "the ghost's colour");
  const lines = log.filter(e => e[0] === "lineTo");
  assert.ok(lines.some(e => e[1] === 40 && e[2] === 10) && lines.some(e => e[1] === 40 && e[2] === 30),
            "lines through the points (cell centres)");
  const nums = log.filter(e => e[0] === "fillText").map(e => [e[1], e[2], e[3]]);
  assert.deepEqual(nums.map(n => n[0]), ["1", "2", "3"], "the points are numbered in route order");
  assert.deepEqual(nums[1].slice(1), [40, 10]);
});

test("ambush view: a mark on the home cell in the ghost's colour, only while show", () => {
  const theme = { cell: 10, ghost: ["#a00", "#0b0", "#00c"] };
  const entry = show => ({ show, ghosts: [{ ghost: 2, ci: 2, home: [5, 7] }] });
  const shut = [];
  ambushView.draw2d(stubCtx(shut), entry(false), theme);
  assert.equal(shut.length, 0);
  const log = [];
  ambushView.draw2d(stubCtx(log), entry(true), theme);
  assert.ok(log.some(e => e[0] === "=strokeStyle" && e[1] === "#00c"));
  const pts = log.filter(e => e[0] === "moveTo" || e[0] === "lineTo" || e[0] === "arc");
  assert.ok(pts.length >= 3, "a mark is drawn");
  for (const p of pts){
    assert.ok(Math.abs(p[1] - 50) <= 5 && Math.abs(p[2] - 70) <= 5, "inside the home cell: " + p);
  }
});

// a View with ghost 1 lurking right next to my hero (on screen), read as
// the owner's seat and as an attacker's seat. ambush-pincer Task 4: the
// AMBUSH no longer hides, so an inline probe plugin answers ghostHidden for
// the templated ghost 1 (the core hook and the render path stay).
const HIDE_PROBE = { id: "hide-probe", version: 1, dims: [], layers: [], kinds: [], rules: [],
                     actions: {}, templates: [], hooks: { ghostHidden: (w, g) => g.ci === 1 } };
function lurkViews(){
  const w = Core.createWorld({ seed: 9, mode: "conquest", owned: true, nHeroes: 2,
                               plugins: [...Core.STD_PLUGINS, HIDE_PROBE] });
  w.heroes[1].alive = true;
  const home = openCells(w, 1)[0];
  assert.equal(w.applyCmd(0, { k: "tpl", ghost: 1, kind: "ghost.ambush", home }), true);
  const at = (me) => {
    const v = JSON.parse(JSON.stringify(buildView(w, me, {})));
    const h = v.heroes[v.me];
    v.ghosts[1].x = h.x + 1; v.ghosts[1].y = h.y;
    v.ghosts[0].x = h.x; v.ghosts[0].y = h.y - 1;
    return v;
  };
  return { owner: at(0), foe: at(1) };
}
function draw(v){
  const log = [];
  const cv = { width: 460, height: 640, dataset: {}, getContext: () => stubCtx(log) };
  const r = createCanvas2D({ assets: loadAssets(PIXEL_NIGHT) });
  r.mount(cv);
  r.frame(v, 0);
  return { log, ghosts: cv.dataset.ghosts };
}

test("render: a hidden ghost is not drawn; the owner's lurking ghost is drawn faded", () => {
  const { owner, foe } = lurkViews();
  assert.equal(foe.ghosts[1].hidden, true);
  assert.equal(owner.ghosts[1].lurk, true);
  assert.equal(owner.ghosts[1].hidden, false);
  const f = draw(foe);
  const fg = f.ghosts.split(",");
  assert.ok(fg.indexOf("0") >= 0, "ghost 0 drawn for the attacker: " + f.ghosts);
  assert.ok(!fg.some(s => s === "1" || s === "1~"), "ghost 1 not drawn for the attacker: " + f.ghosts);
  const col1 = PIXEL_NIGHT.palette.ghost[1];
  assert.ok(!f.log.some(e => e[0] === "=fillStyle" && e[1] === col1), "no body in ghost 1's colour");
  const o = draw(owner);
  assert.ok(o.ghosts.split(",").indexOf("1~") >= 0, "ghost 1 faded for the owner: " + o.ghosts);
  assert.ok(o.ghosts.split(",").indexOf("0") >= 0, "ghost 0 drawn plainly: " + o.ghosts);
  const body = o.log.findIndex(e => e[0] === "=fillStyle" && e[1] === col1);
  assert.ok(body >= 0, "ghost 1's body is drawn for the owner");
  const alpha = o.log.slice(0, body).filter(e => e[0] === "=globalAlpha").pop();
  assert.ok(alpha && alpha[1] > 0 && alpha[1] < 1, "drawn under globalAlpha < 1: " + JSON.stringify(alpha));
});

test("render: the near-ghost frame ignores a hidden ghost", () => {
  const { foe } = lurkViews();
  const v = JSON.parse(JSON.stringify(foe));
  v.state = "play";
  v.ghosts[0].x = v.heroes[v.me].x + 30;      // only the hidden ghost 1 is near
  const frame = l => l.some(e => e[0] === "strokeRect" && e[1] === 5 && e[2] === 5);
  assert.equal(frame(draw(v).log), false, "no danger frame from a hidden ghost");
  const seen = JSON.parse(JSON.stringify(v));
  seen.ghosts[1].hidden = false; seen.ghosts[1].lurk = false;
  assert.equal(frame(draw(seen).log), true, "the frame shows for a visible near ghost");
});

test("texts: the four types and the new hints exist in en and bg", () => {
  const keys = ["cmd.type.guard", "cmd.type.patrol", "cmd.type.hunt", "cmd.type.ambush",
                "cmd.hintRoute", "cmd.hintHome", "cmd.hintHunt", "cmd.clearRoute",
                "cmd.route", "cmd.routeNone", "cmd.home", "cmd.homeNone"];
  for (const k of keys){
    assert.equal(typeof en[k], "string", "en " + k);
    assert.equal(typeof bg[k], "string", "bg " + k);
  }
  assert.equal(en["cmd.type.guard"], "GUARD");
  assert.equal(en["cmd.type.patrol"], "PATROL");
  assert.equal(en["cmd.type.hunt"], "HUNT");
  assert.equal(en["cmd.type.ambush"], "AMBUSH");
  assert.equal(en["cmd.hintRoute"], "tap cells for the route");
  assert.equal(en["cmd.hintHome"], "tap the lookout cell");
  assert.equal(en["cmd.clearRoute"], "CLEAR ROUTE");
});
