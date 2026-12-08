// artifacts-hud.test.mjs — the artifacts' HUD (artifacts plan Task 11;
// split out of artifacts-view.test.mjs in the follow-up 2026-11-22, files
// under 300 lines; the tests are unchanged): the HUD builds the #pack strip
// from its <template>, marks the selected slot `sel`, shows the hearts in
// #hp, a tap on #pack is {k:"next"}, and a timed slot shows ON / OFF.
import { test } from "node:test";
import assert from "node:assert/strict";

const { DRAW } = await import("../src/adapters/assets-pixelnight/artifacts.js");
const { PIXEL_NIGHT } = await import("../src/adapters/assets-pixelnight/theme.js");
const { createHud } = await import("../src/adapters/hud-dom/hud.js");
const en = (await import("../src/lang/en.js")).default;

// a canvas 2d context that records every call and set
function recCtx(log = []){
  return new Proxy({ log }, {
    get: (o, k) => (k === "log" ? o.log : (...a) => { log.push([k, ...a]); }),
    set: (_, k, v) => { log.push(["=" + String(k), v]); return true; },
  });
}

// a tiny DOM: elements with classes, children, templates, getElementById
class El {
  constructor(tag, cls = ""){
    this.tag = tag; this.className = cls; this.children = []; this.textContent = "";
    this.hidden = false; this.style = {}; this.title = ""; this.on = {};
    this.width = 0; this.height = 0; this.ctx = null;
    const self = this;
    this.classList = {
      contains: (c) => self.className.split(" ").includes(c),
      toggle: (c, on) => {
        const l = self.className.split(" ").filter((x) => x && x !== c);
        if (on) l.push(c);
        self.className = l.join(" ");
      },
    };
  }
  append(...c){ this.children.push(...c); }
  appendChild(c){ this.children.push(c); }
  replaceChildren(...c){ this.children = [...c]; }
  remove(){}
  addEventListener(k, f){ this.on[k] = f; }
  getContext(){ return (this.ctx = this.ctx || recCtx()); }
  get firstElementChild(){ return this.children[0] || null; }
  querySelector(sel){
    const c = sel.slice(1);
    for (const ch of this.children){
      if (ch.classList.contains(c)) return ch;
      const f = ch.querySelector(sel);
      if (f) return f;
    }
    return null;
  }
  cloneNode(){
    const n = new El(this.tag, this.className);
    n.width = this.width; n.height = this.height;
    n.children = this.children.map((c) => c.cloneNode(true));
    return n;
  }
}
// the page's markup (index.html): #hp and #pack, the slot and heart templates
function fakePage(){
  const ids = {};
  const tpl = (id, root) => { ids[id] = { content: { firstElementChild: root } }; };
  const slot = new El("div", "pack-slot");
  const icon = new El("canvas", "pack-icon"); icon.width = icon.height = 24;
  const time = new El("div", "pack-time"); time.append(new El("div", "pack-bar"));
  slot.append(icon, new El("span", "pack-count"), new El("span", "pack-hp"), new El("span", "pack-run"), time);
  tpl("tpl-pack-slot", slot);
  const heart = new El("canvas", "heart"); heart.width = heart.height = 12;
  tpl("tpl-heart", heart);
  const hp = new El("div", "hud-hp"), pack = new El("div", "hud-pack");
  hp.append(new El("span", "hud-label")); pack.append(new El("span", "hud-label"));
  ids.hp = hp; ids.pack = pack;
  const doc = { createElement: (tag) => new El(tag), getElementById: (id) => ids[id] ?? null };
  const root = new El("div"); root.ownerDocument = doc;
  return { root, hp, pack };
}
const viewOf = (art) => ({ heroes: [{ score: 0 }, { score: 0 }], me: 1, dots: [], dots0: 0,
                           state: "play", plugins: art ? { artifacts: art } : {} });
const ART = {
  pack: [{ type: "bombs", icon: "bomb", count: 3, left: null, full: null, hp: null },
         { type: "shield", icon: "shield", count: 1, left: 150, full: 600, hp: 4 }],
  sel: 1, hp: 3, hpMax: 5, floor: [], shielded: [], jumps: [], bombs: [], flames: [],
};

test("hud renders pack from template", () => {
  const { root, hp, pack } = fakePage();
  const hud = createHud(root, { sprites: DRAW, art: PIXEL_NIGHT.art });
  hud.update(viewOf(ART), {});
  const slots = pack.children.filter((c) => c.classList.contains("pack-slot"));
  assert.equal(slots.length, 2);
  assert.ok(!slots[0].classList.contains("sel") && slots[1].classList.contains("sel"), "slot 1 is sel");
  assert.equal(slots[0].querySelector(".pack-count").textContent, "3");
  assert.equal(slots[0].querySelector(".pack-time").hidden, true, "bombs: no time bar");
  assert.equal(slots[0].querySelector(".pack-hp").hidden, true, "bombs: no points");
  assert.equal(slots[1].querySelector(".pack-bar").style.width, "25%");
  assert.equal(slots[1].querySelector(".pack-hp").textContent, "4");
  assert.equal(slots[1].title, en["art.shield"]);
  assert.ok(slots[0].querySelector(".pack-icon").ctx.log.length > 0, "the icon is drawn");
  assert.equal(pack.hidden, false);
  assert.equal(pack.children[0].textContent, en["hud.pack"]);
  const hearts = hp.children.filter((c) => c.classList.contains("heart"));
  assert.equal(hearts.length, 5, "hpMax hearts");
  assert.deepEqual(hearts.map((c) => c.classList.contains("on")), [true, true, true, false, false]);
  // the selection moves without a rebuild; a spent slot rebuilds
  hud.update(viewOf({ ...ART, sel: 0 }), {});
  assert.ok(slots[0].classList.contains("sel") && !slots[1].classList.contains("sel"));
  hud.update(viewOf({ ...ART, pack: ART.pack.slice(1), sel: 0 }), {});
  assert.equal(pack.children.filter((c) => c.classList.contains("pack-slot")).length, 1);
  // a tap on the strip: next
  const got = [];
  hud.onIntent((it) => got.push(it));
  pack.on.pointerdown({ preventDefault(){} });
  assert.deepEqual(got, [{ k: "next" }]);
  // no artifacts layer: hidden
  hud.update(viewOf(null), {});
  assert.equal(pack.hidden, true);
  assert.equal(hp.hidden, true);
});

test("hud onIntent keeps one handler: a later call replaces it", () => {
  const { root, pack } = fakePage();
  const hud = createHud(root, { sprites: DRAW, art: PIXEL_NIGHT.art });
  const first = [], second = [];
  hud.onIntent((it) => first.push(it));
  hud.onIntent((it) => second.push(it));
  pack.on.pointerdown({ preventDefault(){} });
  assert.deepEqual(first, [], "the old loop's handler is gone");
  assert.deepEqual(second, [{ k: "next" }]);
  hud.dispose();
  pack.on.pointerdown({ preventDefault(){} });
  assert.deepEqual(second, [{ k: "next" }], "after dispose nothing fires");
});

test("hud without the page's strip still updates (admin page)", () => {
  const root = new El("div");
  root.ownerDocument = { createElement: (tag) => new El(tag), getElementById: () => null };
  const hud = createHud(root);
  assert.doesNotThrow(() => hud.update(viewOf(ART), {}));
  assert.doesNotThrow(() => hud.onIntent(() => {}));
});

// follow-up 2026-11-22: the selected timed slot shows whether it runs
test("hud marks the selected timed slot on or off", () => {
  const { root, pack } = fakePage();
  const hud = createHud(root, { sprites: DRAW, art: PIXEL_NIGHT.art });
  const slotsOf = () => pack.children.filter((c) => c.classList.contains("pack-slot"));
  hud.update(viewOf(ART), {});
  let [bombs, shield] = slotsOf();
  assert.equal(shield.querySelector(".pack-run").hidden, false);
  assert.equal(shield.querySelector(".pack-run").textContent, en["hud.packOff"]);
  assert.equal(shield.classList.contains("run"), false);
  assert.equal(bombs.querySelector(".pack-run").hidden, true, "not timed: no marker");
  const on = { ...ART, pack: [ART.pack[0], { ...ART.pack[1], on: true }] };
  hud.update(viewOf(on), {});
  [bombs, shield] = slotsOf();
  assert.equal(shield.querySelector(".pack-run").textContent, en["hud.packOn"]);
  assert.equal(shield.classList.contains("run"), true);
  hud.update(viewOf({ ...on, sel: 0 }), {});
  [bombs, shield] = slotsOf();
  assert.equal(shield.querySelector(".pack-run").hidden, true, "not selected: no marker");
  assert.equal(shield.classList.contains("run"), false);
});

// owner 2026-12-08: a tap on a slot picks it directly
test("a tap on a slot is {k:'pick'}; a second pick counts from the first one's slot", () => {
  const { root, pack } = fakePage();
  const hud = createHud(root, { sprites: DRAW, art: PIXEL_NIGHT.art });
  const three = { ...ART, pack: [...ART.pack, { type: "bombs", icon: "bomb", count: 1, left: null, full: null, hp: null }], sel: 0 };
  hud.update(viewOf(three), {});
  const slots = pack.children.filter((c) => c.classList.contains("pack-slot"));
  const tapOn = (el) => pack.on.pointerdown({ preventDefault(){}, target: { closest: () => el } });
  const got = [];
  hud.onIntent((it) => got.push(it));
  tapOn(slots[2]);
  assert.deepEqual(got.at(-1), { k: "pick", i: 2, from: 0, n: 3 });
  tapOn(slots[1]);
  assert.deepEqual(got.at(-1), { k: "pick", i: 1, from: 2, n: 3 }, "the first pick is still on its way");
  hud.update(viewOf({ ...three, sel: 1 }), {});
  tapOn(slots[0]);
  assert.deepEqual(got.at(-1), { k: "pick", i: 0, from: 1, n: 3 }, "landed: from the shown selection");
  tapOn(slots[0]);
  assert.deepEqual(got.at(-1), { k: "pick", i: 0, from: 1, n: 3 }, "the same slot again: from the shown selection");
});
