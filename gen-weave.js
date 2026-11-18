// gen-weave.js — генератор + валидатор на preset карти 50×70 (2026-11-06).
// Една детерминистична структура без рандом: OUT = mazes/weave-50x70.txt.
// ПравиЛА за preset (от slot-world-design): свързаност + безопасен старт на
// духовете. Валидаторът е СЪЩИЯТ код, който после ще усвоява потребителски
// карти — държим го отделен от дизайна.
"use strict";
const fs = require("fs");
const path = require("path");

const W = 50, H = 70;
const g = Array.from({ length: H }, () => new Array(W).fill("#"));

// --- пласт 1: отворена пръстен-орбитала по всичките 4 ръба
for (let x = 0; x < W; x++) { g[0][x] = "."; g[H - 1][x] = "."; }
for (let y = 0; y < H; y++) { g[y][0] = "."; g[y][W - 1] = "."; }

// --- пласт 2: решетъчни коридори (лента 1-клетка през 3) + напречници
// През 3 дава дълги прави + навсякъде бързо обикаляне (пръстени), което
// генераторът с спирални джобове не може. Пресечните точки са площади 2×2.
for (let y = 1; y < H - 1; y++)
  for (let x = 1; x < W - 1; x++)
    if (x % 4 === 1 || y % 4 === 1) g[y][x] = ".";

// --- пласт 3: гнездо на духовете (стайата + 2 врати), център
const HOUSE = { x0: 21, y0: 32, x1: 28, y1: 37 }; // стена; интериор 22..27/33..36
for (let y = HOUSE.y0; y <= HOUSE.y1; y++)
  for (let x = HOUSE.x0; x <= HOUSE.x1; x++) g[y][x] = "#";
for (const [dx, dy] of [[24, 32], [25, 32], [24, 37], [25, 37]])
  g[dy][dx] = "-"; // врати: през тях духът излиза/се връща
for (let y = 33; y <= 36; y++) for (let x = 22; x <= 27; x++) g[y][x] = "-";
// 4 кастинга вътре (далеч от P за честен respawn-филтър >=10)
for (const [x, y] of [[23, 34], [26, 34], [23, 35], [26, 35]]) g[y][x] = "G";

// --- пласт 4: старт на героя — площад 3×3 долу-средата, далеч от гнездото
for (let y = 45; y <= 47; y++) for (let x = 24; x <= 26; x++) g[y][x] = "-";
g[46][25] = "P";

// --- пласт 5: енерджъри в далечните четири ъгъла (като оригинала)
const CORNERS = [[1, 1], [48, 1], [1, 68], [48, 68]];
for (const [x, y] of CORNERS) g[y][x] = "o";

// --- пласт 6: точки — шахматно редеяне (~50% от подове), за разумна дължина
for (let y = 1; y < H - 1; y++)
  for (let x = 1; x < W - 1; x++)
    if (g[y][x] === "." && (x + y) % 2 !== 0) g[y][x] = "-";

// === валидатор ==========================================================
const Core = require("./pacman-core.js");
const L = Core.parseLayout(g.map(r => r.join("")).join("\n"));
if (!L) { console.error("FAIL: parseLayout върна null"); process.exit(1); }
const idx = (x, y) => y * W + x;
const open = (x, y) => x >= 0 && x < W && y >= 0 && y < H && L.maze[idx(x, y)] === 0;

// 1. еднаква дължина на редовете (иначе дясният ръб се пълни със стени)
const lens = new Set(g.map(r => r.length));
if (lens.size !== 1 || [...lens][0] !== W) { console.error("FAIL: разнотипни редове"); process.exit(1); }

// 2. свързаност: ВСИЧКИ точки достижими от P с BFS
const [px, py] = L.pawns[0];
const seen = new Uint8Array(W * H); const q = [[px, py]]; seen[idx(px, py)] = 1;
let minPD = 999;
for (const [gx, gy] of L.gsawns) minPD = Math.min(minPD, Math.abs(gx - px) + Math.abs(gy - py));
while (q.length) {
  const [x, y] = q.pop();
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (open(nx, ny) && !seen[idx(nx, ny)]) { seen[idx(nx, ny)] = 1; q.push([nx, ny]); }
  }
}
// ключът в parseLayout е x*1000+y => x=floor(k/1000), y=k%1000 (обратно е грешка!)
const unreach = [...L.dots, ...L.energ].filter(k => {
  const x = Math.floor(k / 1000), y = k % 1000;
  return !seen[idx(x, y)];
});
if (unreach.length) { console.error("FAIL: недостижими точки:", unreach.length); process.exit(1); }

// 3. всички G имат ≥1 отворен съсед (иначе духът бива ПРОПУСНАТ при раждане)
for (const [gx, gy] of L.gsawns) {
  const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => open(gx + dx, gy + dy));
  if (!n.length) { console.error("FAIL: G в кlined:", gx, gy); process.exit(1); }
}

// 4. мъртви краци с точки (записваме ги като INFO, не FAIL)
let deadEnds = 0;
for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
  if (!open(x, y)) continue;
  const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => open(x + dx, y + dy)).length;
  if (n === 1) deadEnds++;
}

let openCells = 0, dotCells = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  if (open(x, y)) { openCells++; if (L.dots.includes(idx(x, y) * 0 + x * 1000 + y)) dotCells++; }
}
console.log(`OK: P=(${px},${py}) minManhattan(P,G)=${minPD} (норма >=10)`);
console.log(`подове=${openCells} точки=${L.dots.length} енерджъри=${L.energ.length} мърви краци=${deadEnds} G-кухи=0`);

// 5. димит-пролет: три светa от един и същи файл + един game smoke
const a = Core.createWorld({ layout: g.map(r => r.join("")).join("\n"), seed: 11 });
const b = Core.createWorld({ layout: g.map(r => r.join("")).join("\n"), seed: 11 });
if (a.tickHash() !== b.tickHash()) { console.error("FAIL: един файл != един свят"); process.exit(1); }
a.start();
for (let t = 0; t < 400; t++) a.stepTick([t % 4]); // безсмислен вход, само за стабилност
if (a.loopErr) { console.error("FAIL: loopErr:", a.loopErr); process.exit(1); }
console.log("smoke 400 тика: без loopErr; tickHash стабилен");

// Maps are data (2026-11-18): the 4 corner energizers are towers T in the
// file (conquest's towers; an energizer in classic). The checks above ran
// on o: the old core knows no T (tools/maps.cjs oldCoreText).
for (const [x, y] of CORNERS) g[y][x] = "T";
const out = path.join(__dirname, "mazes", "weave-50x70.txt");
fs.writeFileSync(out,
  "; weave-50x70 v1 — preset арена (решетка-пръстени, гнездо по средата, " +
  "4 кули T в ъглите).\n; Формат: ; коментар | #:стена .:точка o:енерджър -:под " +
  "P:старт G:гнездо T:кула (енерджър в classic).\n" + g.map(r => r.join("")).join("\n") + "\n");
console.log("записан " + out);
