// settings.test.mjs — the player's settings: the store (defaults, save / load
// round trip, rebind, conflicts, reset, subscribe), the volume mapping
// 0..100 -> gain, the key -> action index, the key-capture table, the keys
// adapters reading the bindings, and the audio adapter's per-group volume.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSettingsStore, SETTINGS_KEY } from "../src/app/settings/store.js";
import { sanitize } from "../src/app/settings/sanitize.js";
import { conflictsOf } from "../src/app/settings/conflicts.js";
import { gainOf, clampPct } from "../src/app/settings/volume.js";
import { bindVolumes } from "../src/app/settings/audio-volumes.js";
import { indexOf, keyLookup } from "../src/adapters/input-keys/bind-index.js";
import { captureOf } from "../src/adapters/hud-dom/key-capture.js";
import { keyLabel } from "../src/adapters/hud-dom/key-label.js";
import { createDesktopKeys } from "../src/adapters/input-keys/keys-desktop.js";
import { createKeys } from "../src/adapters/input-keys/keys.js";
import { createAudio } from "../src/adapters/audio-webaudio/audio.js";
import { cueGroupOf } from "../src/adapters/audio-webaudio/sound-groups.js";
import { KEY_ACTIONS, KEY_SLOTS, DEFAULT_BINDINGS } from "../src/config/keys.js";
import { SOUND_GROUPS, VOLUME_DEFAULTS, VOLUME_CURVE, AUDIO } from "../src/config/audio.js";

const DEFAULTS = { keys: DEFAULT_BINDINGS, volumes: VOLUME_DEFAULTS, slots: KEY_SLOTS };
function memStore(init = {}){
  const m = new Map(Object.entries(init));
  return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const make = (storage = memStore()) => createSettingsStore({ storage, defaults: DEFAULTS });

test("config: every action has KEY_SLOTS default keys and every group a default volume", () => {
  for (const a of KEY_ACTIONS) assert.equal(DEFAULT_BINDINGS[a].length, KEY_SLOTS, a);
  assert.deepEqual(Object.keys(VOLUME_DEFAULTS), [...SOUND_GROUPS]);
  for (const g of ["master", "music", "riffDanger", "riffLog", "sfx"]) assert.ok(SOUND_GROUPS.includes(g), g);
  assert.deepEqual(conflictsOf(DEFAULT_BINDINGS), new Set(), "the defaults have no conflict");
});

test("store: an empty storage gives the defaults", () => {
  const s = make();
  assert.deepEqual(s.bindings(), { ...DEFAULT_BINDINGS });
  for (const g of SOUND_GROUPS) assert.deepEqual(s.volumes()[g], { pct: VOLUME_DEFAULTS[g], muted: false });
  assert.equal(s.conflicts().size, 0);
});

test("store: save / load round trip", () => {
  const storage = memStore();
  const a = make(storage);
  a.rebind("up", 0, "I"); a.rebind("use", 1, "x"); a.setVolume("music", 35); a.setMuted("riffLog", true);
  assert.ok(storage.m.has(SETTINGS_KEY));
  const b = make(storage);
  assert.deepEqual(b.state(), a.state());
  assert.deepEqual(b.bindings().up, ["i", "w"]);
  assert.deepEqual(b.bindings().use, [" ", "x"]);
  assert.deepEqual(b.volumes().music, { pct: 35, muted: false });
  assert.deepEqual(b.volumes().riffLog, { pct: 100, muted: true });
});

test("store: rebind sets one slot, empty clears it; unknown action / slot ignored", () => {
  const s = make();
  s.rebind("map", 1, "G");
  assert.deepEqual(s.bindings().map, ["m", "g"]);
  s.rebind("map", 0, "");
  assert.deepEqual(s.bindings().map, ["", "g"]);
  const before = s.state();
  s.rebind("nope", 0, "x"); s.rebind("map", 2, "x"); s.rebind("map", -1, "x");
  assert.equal(s.state(), before);
});

test("store: conflict detection: the same key in two places", () => {
  const s = make();
  s.rebind("command", 0, "w");           // w already moves up
  assert.deepEqual(s.conflicts(), new Set(["w"]));
  s.rebind("command", 0, "c");
  assert.equal(s.conflicts().size, 0);
  assert.deepEqual(conflictsOf({ a: ["x", "x"], b: ["", ""] }), new Set(["x"]));
});

test("store: reset keys / volumes each reset only their half", () => {
  const s = make();
  s.rebind("left", 0, "j"); s.setVolume("sfx", 10); s.setMuted("master", true);
  s.resetKeys();
  assert.deepEqual(s.bindings(), { ...DEFAULT_BINDINGS });
  assert.equal(s.volumes().sfx.pct, 10);
  s.resetVolumes();
  assert.deepEqual(s.volumes().sfx, { pct: VOLUME_DEFAULTS.sfx, muted: false });
  assert.deepEqual(s.volumes().master, { pct: VOLUME_DEFAULTS.master, muted: false });
});

test("store: subscribe hears every change; unsubscribe stops it; volumes clamp", () => {
  const s = make(), got = [];
  const off = s.subscribe((st) => got.push(st));
  s.setVolume("music", 150); s.setVolume("music", -3); s.setVolume("music", 42.6);
  assert.deepEqual(got.map((st) => st.volumes.music.pct), [100, 0, 43]);
  off();
  s.setVolume("music", 1);
  assert.equal(got.length, 3);
  s.setVolume("nope", 5);
  assert.equal(s.volumes().nope, undefined);
});

test("store: broken, blocked or foreign storage gives the defaults", () => {
  assert.deepEqual(make(memStore({ [SETTINGS_KEY]: "{oops" })).bindings(), { ...DEFAULT_BINDINGS });
  const throwing = { getItem(){ throw new Error("blocked"); }, setItem(){ throw new Error("blocked"); } };
  const s = make(throwing);
  s.setVolume("ui", 5);                  // a failed save is no error
  assert.equal(s.volumes().ui.pct, 5);
  assert.deepEqual(createSettingsStore({ storage: null, defaults: DEFAULTS }).volumes().master.pct, VOLUME_DEFAULTS.master);
});

test("sanitize: bad and unknown values dropped, missing ones defaulted", () => {
  const s = sanitize({ keys: { up: ["Q", 7], bogus: ["z"] }, volumes: { music: { pct: "x", muted: 1 }, sfx: { pct: 250 }, bogus: {} } }, DEFAULTS);
  assert.deepEqual(s.keys.up, ["q", ""]);
  assert.deepEqual(s.keys.down, DEFAULT_BINDINGS.down);
  assert.equal(s.keys.bogus, undefined);
  assert.deepEqual(s.volumes.music, { pct: VOLUME_DEFAULTS.music, muted: false });
  assert.deepEqual(s.volumes.sfx, { pct: 100, muted: false });
  assert.equal(s.volumes.bogus, undefined);
});

test("volume mapping: 0..100 % -> gain by the curve, 0 when muted", () => {
  assert.equal(gainOf({ pct: 100, muted: false }, 2), 1);
  assert.equal(gainOf({ pct: 0, muted: false }, 2), 0);
  assert.equal(gainOf({ pct: 50, muted: false }, 2), 0.25);
  assert.equal(gainOf({ pct: 50, muted: false }, 1), 0.5);
  assert.equal(gainOf({ pct: 80, muted: true }, 2), 0);
  assert.equal(gainOf({ pct: 300, muted: false }, VOLUME_CURVE), 1);
  assert.equal(clampPct(-1), 0); assert.equal(clampPct("x"), 0);
  let prev = -1;
  for (let p = 0; p <= 100; p += 10){ const g = gainOf({ pct: p }, VOLUME_CURVE); assert.ok(g > prev); prev = g; }
});

test("bindVolumes: every group now, then again on each change", () => {
  const s = make(), got = [];
  bindVolumes(s, (g, v) => got.push([g, v]), 2);
  assert.deepEqual(got.map(([g]) => g), [...SOUND_GROUPS]);
  got.length = 0;
  s.setVolume("music", 50);
  assert.deepEqual(got.find(([g]) => g === "music"), ["music", 0.25]);
});

test("bind index: key -> action, the first action in the order wins a shared key", () => {
  const m = indexOf({ up: ["w", ""], command: ["w", "c"] }, KEY_ACTIONS);
  assert.equal(m.get("w"), "up"); assert.equal(m.get("c"), "command"); assert.equal(m.has(""), false);
  let b = { up: ["w"] }, reads = 0;
  const look = keyLookup(() => { reads++; return b; }, KEY_ACTIONS);
  assert.equal(look("w"), "up"); assert.equal(look("x"), null);
  b = { down: ["w"] };
  assert.equal(look("w"), "down");
  assert.equal(reads, 3);
});

test("key capture: Esc cancels, Backspace / Delete clear, modifiers skip, others bind lower case", () => {
  assert.deepEqual(captureOf({ key: "Escape" }), { act: "cancel" });
  assert.deepEqual(captureOf({ key: "Backspace" }), { act: "clear" });
  assert.deepEqual(captureOf({ key: "Delete" }), { act: "clear" });
  for (const key of ["Shift", "Control", "Alt", "Meta", "Tab", ""]) assert.equal(captureOf({ key }).act, "skip", key);
  assert.equal(captureOf({ key: "k", ctrlKey: true }).act, "skip");
  assert.deepEqual(captureOf({ key: "K" }), { act: "bind", key: "k" });
  assert.deepEqual(captureOf({ key: "ArrowUp" }), { act: "bind", key: "arrowup" });
  assert.deepEqual(captureOf({ key: " " }), { act: "bind", key: " " });
});

test("key label: named keys through the language file, letters upper case, empty slot", () => {
  const t = (k) => "<" + k + ">";
  assert.equal(keyLabel(" ", t), "<key.space>");
  assert.equal(keyLabel("arrowup", t), "<key.up>");
  assert.equal(keyLabel("", t), "<settings.none>");
  assert.equal(keyLabel("q", t), "Q");
  assert.equal(keyLabel("pagedown", t), "Pagedown");
});

// the keys adapters with the settings port
function fakeWin(){
  const ls = {};
  return { addEventListener(k, f){ (ls[k] = ls[k] || []).push(f); }, removeEventListener(k, f){ ls[k] = (ls[k] || []).filter((g) => g !== f); },
           fire(k, e){ for (const f of ls[k] || []) f(e); } };
}
const ev = (key) => ({ key, repeat: false, target: { tagName: "BODY" }, preventDefault(){} });

test("desktop keys read the store's bindings live", () => {
  const s = make(), w = fakeWin(), got = [], calls = [];
  const keys = createDesktopKeys(w, { bindings: s.bindings, onMap: () => calls.push("map") });
  keys.onIntent((i) => got.push(i));
  w.fire("keydown", ev("i"));
  assert.deepEqual(got, []);
  s.rebind("up", 0, "i");
  w.fire("keydown", ev("I")); w.fire("keydown", ev("ArrowUp")); w.fire("keydown", ev("w"));
  assert.deepEqual(got, [{ k: "dir", d: 0 }, { k: "dir", d: 0 }]);
  s.rebind("map", 0, "tab");
  w.fire("keydown", ev("m")); w.fire("keydown", ev("Tab"));
  assert.deepEqual(calls, ["map"]);
});

test("mobile keys read the store's bindings: turn and alert jump", () => {
  const s = make(), w = fakeWin(), got = []; let jumps = 0;
  const keys = createKeys(w, { bindings: s.bindings, onAlertJump: () => jumps++ });
  keys.onIntent((i) => got.push(i));
  s.rebind("left", 1, "j"); s.rebind("alertJump", 0, "k");
  w.fire("keydown", ev("j")); w.fire("keydown", ev("a")); w.fire("keydown", ev("k")); w.fire("keydown", ev("f"));
  assert.deepEqual(got, [{ k: "turn", s: -1 }]);
  assert.equal(jumps, 1);
});

test("slot1..slot9: digits pick backpack slots 0..8 on both keyboards, no repeat, rebindable", () => {
  for (let n = 1; n <= 9; n++) assert.deepEqual(DEFAULT_BINDINGS["slot" + n], [String(n), ""]);
  assert.ok(KEY_ACTIONS.indexOf("slot1") === KEY_ACTIONS.indexOf("next") + 1);
  for (const create of [createDesktopKeys, createKeys]){
    const s = make(), w = fakeWin(), got = [];
    create(w, { bindings: s.bindings }).onIntent((i) => got.push(i));
    for (let n = 1; n <= 9; n++) w.fire("keydown", ev(String(n)));
    assert.deepEqual(got, Array.from({ length: 9 }, (_, i) => ({ k: "pick", i })), create.name);
    w.fire("keydown", { ...ev("3"), repeat: true });
    assert.equal(got.length, 9);
    s.rebind("slot3", 0, "z");
    w.fire("keydown", ev("3")); w.fire("keydown", ev("z"));
    assert.deepEqual(got.slice(9), [{ k: "pick", i: 2 }]);
    const legacy = fakeWin(), g2 = [];             // no settings port: the defaults
    create(legacy, {}).onIntent((i) => g2.push(i));
    legacy.fire("keydown", ev("9"));
    assert.deepEqual(g2, [{ k: "pick", i: 8 }]);
  }
});

// the audio adapter: one gain node per group, every source routed to its group
function fakeCtx(){
  const nodes = [];
  const param = () => { const p = { value: 0, calls: [] };
    for (const m of ["setValueAtTime", "setTargetAtTime", "linearRampToValueAtTime", "exponentialRampToValueAtTime", "cancelScheduledValues"])
      p[m] = (...a) => { p.calls.push([m, ...a]); }; return p; };
  const node = (type) => { const n = new Proxy({ type, out: [], gain: param(), frequency: param(), detune: param(), Q: param(),
    threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), buffer: null,
    connect(d){ n.out.push(d); return d; } }, { get: (o, k) => (k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
    nodes.push(n); return n; };
  return { nodes, currentTime: 0, sampleRate: 100, state: "running", destination: node("dest"),
    suspend(){}, resume(){}, close(){},
    createGain: () => node("gain"), createOscillator: () => node("osc"), createBiquadFilter: () => node("filter"),
    createBufferSource: () => node("src"), createDynamicsCompressor: () => node("comp"), createWaveShaper: () => node("shaper"),
    createBuffer: (c, n) => ({ getChannelData: () => new Float32Array(n) }) };
}

test("audio: a group volume set before the unlock is the group's gain after it; later ones glide", () => {
  let ctx = null;
  const win = { AudioContext: function(){ ctx = fakeCtx(); return ctx; } };
  const a = createAudio({ numbers: { ...AUDIO, seed: 1 }, win, doc: null });
  a.setVolume("music", 0.25);
  a.unlock();
  const gains = ctx.nodes.filter((n) => n.type === "gain");
  const music = gains.find((n) => n.gain.value === 0.25);
  assert.ok(music, "the music group starts at the level set before unlock");
  a.setVolume("music", 0.5);
  assert.ok(music.gain.calls.some(([m, v]) => m === "setTargetAtTime" && v === 0.5));
  a.setVolume("nope", 0.1);              // an unknown group: nothing
  a.dispose();                           // the music's timer goes
});

test("audio: cues by group — order / delivered are interface sounds, the rest game sounds", () => {
  assert.equal(cueGroupOf("order"), "ui"); assert.equal(cueGroupOf("delivered"), "ui");
  for (const c of ["pelletA", "power", "die", "ambush", "conquered"]) assert.equal(cueGroupOf(c), "sfx", c);
});

test("every text key the Settings panel uses exists in en", async () => {
  const en = (await import("../src/lang/en.js")).default;
  const fs = await import("node:fs");
  const used = [...KEY_ACTIONS.map((a) => "settings.action." + a), ...SOUND_GROUPS.map((g) => "settings.group." + g),
    "settings.title", "settings.mute", "settings.pct", "settings.press", "settings.none",
    "key.space", "key.up", "key.down", "key.left", "key.right", "key.enter", "key.escape"];
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  for (const tpl of html.match(/<template id="settings[^"]*">.*?<\/template>/gs) || [])
    for (const m of tpl.matchAll(/data-t="([^"]+)"/g)) used.push(m[1]);
  assert.ok(used.includes("settings.resetKeys"));
  for (const k of used) assert.ok(Object.hasOwn(en, k), k);
});
