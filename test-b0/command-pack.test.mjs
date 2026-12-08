// command-pack.test.mjs — ghost-command Task 6: the COMMAND panel's group,
// pack row, message line and the bait's way to the relay (no browser: a DOM
// just big enough, the real index.html read for its template).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCommandPanel } from "../src/adapters/hud-dom/command-panel.js";
import { BaitWiring } from "../src/app/command/bait-wiring.js";
import { ECON_OUT, ECON_T } from "../src/adapters/net-relay/relay-protocol.js";
import en from "../src/lang/en.js";
import bg from "../src/lang/bg.js";

function el(extra = {}){
  const on = {};
  const e = {
    dataset: {}, style: {}, hidden: false, className: "", textContent: "", off: false, lit: false,
    classList: { toggle(n, v){ if (n === "on") e.lit = !!v; } },
    toggleAttribute(n, v){ if (n === "data-off") e.off = !!v; },
    addEventListener(t, f){ (on[t] ||= []).push(f); }, removeEventListener(){},
    fire(t, ev = {}){ for (const f of on[t] || []) f({ stopPropagation(){}, preventDefault(){}, ...ev }); },
    querySelectorAll: () => [], querySelector: () => null, remove(){}, closest: () => e,
    ...extra,
  };
  return e;
}
const btn = (data) => el({ dataset: data, querySelector: (s) => ({ ".cmdp-dot": el(), ".cmdp-gn": el() })[s] || null });

function fakeDom(){
  const ghosts = [0, 1, 2, 3].map(i => btn({ ghost: String(i) }));
  const all = btn({ x: "all" }), patrol = btn({ type: "patrol" }), ambush = btn({ type: "ambush" });
  const clear = btn({ x: "clear" }), close = btn({ x: "close" }), jump = btn({ x: "jump" });
  const row = el({ replaceChildren(...k){ row.kids = k; }, querySelectorAll: () => row.kids });
  row.kids = [];
  const msg = el({ hidden: true });
  const planBox = el({ clientWidth: 100, clientHeight: 100 });
  const plan = el({ getContext: () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } }),
                    parentNode: planBox, getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) });
  const buttons = [jump, ...ghosts, all, patrol, ambush, clear, close];
  const SEL = { "button": buttons, "button[data-ghost]": ghosts, "canvas[data-icon]": [] };
  const panel = el({ querySelectorAll: (s) => SEL[s] || [], contains: () => true,
    querySelector: (s) => ({ "canvas.cmdp-plan": plan, ".cmdp-pack": row, ".cmdp-msg": msg })[s] || null });
  const item = () => el({ querySelector: (s) => ({ ".cmdp-in": el(), ".cmdp-ic": el() })[s] || null });
  const itemTpl = { content: { firstElementChild: { cloneNode: () => item() } } };
  const TPL = { cmdBtnTpl: el(), cmdPanelTpl: panel };
  const doc = { getElementById: (id) => (id === "cmdPackItemTpl" ? itemTpl
      : { content: { firstElementChild: { cloneNode: () => TPL[id] } } }),
    defaultView: { devicePixelRatio: 1, getComputedStyle: () => ({ color: "" }) } };
  return { root: { ownerDocument: doc, append(){} }, btn: TPL.cmdBtnTpl, panel, plan, row, msg,
           ghosts, all, patrol, ambush, clear, close };
}
const COL = { ghost: () => "#fff", hero: () => "#fff", ours: "#0f0", foreign: "#f00", wall: "#00f", ink: "#000" };
const view = (floor = []) => ({ mode: "owned", me: 0, conquest: { ownerSeat: 0 }, cols: 10, rows: 10,
  maze: new Array(100).fill(0), heroes: [], tick: 1, plugins: { artifacts: { floor } },
  ghosts: [0, 1, 2, 3].map(ci => ({ x: 5, y: 5, ci })) });
const PACK = [{ type: "shield", count: 2 }, { type: "bomb", count: 1 }];

function open(pack){
  const d = fakeDom(), sent = [], bait = [];
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, pack: () => pack,
    onBait: (i) => { bait.push(i); return true; } });
  p.onIntent((i) => { sent.push(i); });
  p.update(view(), { cmd: true });
  d.btn.fire("click");
  return { d, p, sent, bait };
}
const tapPlan = (d, x = 55, y = 55) => d.plan.fire("pointerup", { clientX: x, clientY: y });

test("an open panel: the four ghosts are in the group, framed (lit)", () => {
  const { d } = open(PACK);
  assert.deepEqual(d.ghosts.map(g => g.lit), [true, true, true, true]);
  assert.equal(d.patrol.lit, true);
  assert.equal(d.ambush.lit, false);
});

test("a tap on the plan: four PATROL commands go out in the same frame", () => {
  const { d, p, sent } = open(PACK);
  tapPlan(d);
  p.update(view(), { cmd: true });
  assert.equal(sent.length, 4);
  assert.deepEqual(sent.map(i => i.c.ghost), [0, 1, 2, 3]);
  assert.ok(sent.every(i => i.k === "cmd" && i.c.k === "tpl"));
});

test("an empty pack: AMBUSH is dimmed and the line says there is no item", () => {
  const { d } = open([]);
  assert.equal(d.ambush.off, true);
  assert.equal(d.patrol.off, false);
  assert.equal(d.msg.hidden, false);
  assert.equal(d.msg.textContent, en["cmd.bait.none"]);
});

test("with items: the row lists them, the first is lit, a press lights another and its type goes out", () => {
  const { d, p, sent, bait } = open(PACK);
  assert.equal(d.ambush.off, false);
  assert.equal(d.msg.hidden, true);
  assert.equal(d.row.kids.length, 2);
  assert.deepEqual(d.row.kids.map(b => b.lit), [true, false]);
  d.row.kids[1].dataset.bait = "bomb";
  d.panel.fire("click", { target: d.row.kids[1] });
  assert.deepEqual(d.row.kids.map(b => b.lit), [false, true]);
  d.panel.fire("click", { target: d.ambush });
  tapPlan(d);
  p.update(view(), { cmd: true });
  assert.deepEqual(bait.map(i => [i.k, i.type, i.x, i.y]), [["bait", "bomb", 5, 5]]);
  assert.equal(sent.some(i => i.k === "bait"), false, "the bait never reaches the loop");
  assert.equal(sent.length, 4, "a tplClear per ghost");
});

test("a pile already on the cell: the line says so and nothing goes out", () => {
  const d = fakeDom(), bait = [];
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, pack: () => PACK, onBait: (i) => { bait.push(i); return true; } });
  const v = view([{ x: 5, y: 5, sprite: "box" }]);
  p.update(v, { cmd: true }); d.btn.fire("click");
  d.panel.fire("click", { target: d.ambush });
  tapPlan(d);
  p.update(v, { cmd: true });
  assert.equal(d.msg.textContent, en["cmd.bait.busy"]);
  assert.equal(bait.length, 0);
});

test("the relay's refusal shows its text; clearing hides the line", () => {
  const { d, p } = open(PACK);
  p.say("refused.baitOwner");
  assert.equal(d.msg.textContent, en["refused.baitOwner"]);
  assert.equal(d.msg.hidden, false);
  p.say(null);
  assert.equal(d.msg.hidden, true);
});

test("CLEAR is a bait intent for the relay, not the loop", () => {
  const { d, p, sent, bait } = open(PACK);
  d.panel.fire("click", { target: d.clear });
  p.update(view(), { cmd: true });
  assert.deepEqual(bait, [{ k: "bait", clear: true }]);
  assert.equal(sent.length, 0);
});

test("a bait send the relay line refuses waits for the next frame", () => {
  const d = fakeDom(); let ok = false, n = 0;
  const p = createCommandPanel({ root: d.root, col: COL, sz: {}, pack: () => PACK, onBait: () => { n++; return ok; } });
  p.update(view(), { cmd: true }); d.btn.fire("click");
  d.panel.fire("click", { target: d.clear });
  p.update(view(), { cmd: true });
  ok = true;
  p.update(view(), { cmd: true });
  p.update(view(), { cmd: true });
  assert.equal(n, 2, "once refused, once accepted, then gone");
});

// ---- the template ----
const HTML = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const TPL = HTML.match(/<template id="cmdPanelTpl">([\s\S]*?)<\/template>/)[1];

test("the template: ALL and the two kinds are there, the old buttons are gone", () => {
  for (const k of ['data-x="all"', 'data-type="patrol"', 'data-type="ambush"', 'class="cmdp-pack"', 'class="cmdp-msg"', 'data-x="clear"'])
    assert.ok(TPL.includes(k), k);
  for (const k of ["data-detect", "data-mod", 'data-type="guard"', 'data-type="hunt"'])
    assert.equal(TPL.includes(k), false, k);
  assert.match(HTML, /<template id="cmdPackItemTpl">[^]*data-bait=/);
});

test("the template is not taller than before: today's 9 rows, the new message line starts hidden", () => {
  const rows = [...TPL.matchAll(/<div class="cmdp-(?:title|r|h|pbox|key|msg)"([^>]*)>/g)];
  assert.equal(rows.length, 10);
  assert.equal(rows.filter(m => !/\bhidden\b/.test(m[1])).length, 8, "the title and the message line start hidden");
});

// ---- the page's wiring ----
test("BaitWiring: intents go to the relay with the commanded maze, refusals show", () => {
  const out = [], says = [];
  let code = "MAZE-A";
  const w = new BaitWiring({ net: () => ({ bait: (c, i) => { out.push([c, i]); return true; } }),
                             code: () => code, say: (k) => says.push(k) });
  assert.equal(w.send({ k: "bait", type: "bomb", x: 2, y: 3 }), true);
  assert.deepEqual(out, [["MAZE-A", { k: "bait", type: "bomb", x: 2, y: 3 }]]);
  w.onMsg({ t: "bait", code: "MAZE-A", refused: "refused.baitAsleep" });
  w.onMsg({ t: "bait", code: "MAZE-A", ok: true });
  w.onMsg({ t: "bait", code: "MAZE-B", refused: "refused.baitOwner" });
  assert.deepEqual(says, ["refused.baitAsleep", null], "another maze's answer is not shown");
  code = "";
  assert.equal(w.send({ k: "bait", clear: true }), true, "no maze commanded: nothing to send");
  assert.equal(out.length, 1);
});
test("BaitWiring: the pack is my main view's, null without one", () => {
  const w = new BaitWiring({ net: () => null, code: () => "X", say(){} });
  assert.equal(w.pack(), null);
  w.view({ plugins: { artifacts: { pack: PACK } } });
  assert.equal(w.pack(), PACK);
  w.view({ plugins: {} });
  assert.equal(w.pack(), null);
  assert.equal(w.send({ k: "bait", clear: true }), false, "no net yet: try again");
});
test("the relay messages: {t:bait, code, type, x, y} and {t:bait, code, clear}", () => {
  assert.ok(ECON_T.has("bait"));
  assert.deepEqual(ECON_OUT.bait("M", { k: "bait", type: "bomb", x: 1, y: 2 }), { t: "bait", code: "M", type: "bomb", x: 1, y: 2 });
  assert.deepEqual(ECON_OUT.bait("M", { k: "bait", clear: true }), { t: "bait", code: "M", clear: true });
  assert.equal(ECON_OUT.bait("", { clear: true }), null);
  assert.equal(ECON_OUT.bait("M", { type: "bomb", x: 1.5, y: 2 }), null);
  assert.equal(ECON_OUT.bait("M", null), null);
});

// ---- the texts ----
const KEYS = ["cmd.all", "cmd.type.patrol", "cmd.type.ambush", "cmd.clear", "cmd.bait.none", "cmd.bait.busy",
              "refused.baitOwner", "refused.baitNoItem", "refused.baitAsleep", "refused.baitCell", "refused.baitPackFull"];
test("the texts: every key in English and Bulgarian, the brief's wording", () => {
  for (const k of KEYS){ assert.ok(en[k], "en " + k); assert.ok(bg[k], "bg " + k); }
  assert.equal(en["cmd.bait.none"], "No item for bait");
  assert.equal(en["cmd.bait.busy"], "Something lies there");
  assert.equal(en["refused.baitOwner"], "Not your maze");
  assert.equal(en["refused.baitNoItem"], en["cmd.bait.none"]);
  assert.equal(en["refused.baitAsleep"], "The maze is asleep");
  assert.equal(bg["cmd.all"], "ВСИЧКИ");
  assert.equal(bg["refused.baitNoItem"], bg["cmd.bait.none"]);
});
