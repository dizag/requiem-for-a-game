# Market Part 2: Missions at the Market — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** At a market a player can sell the mission package they carry to another player, and post a courier mission (an artifact plus a prepaid reward) that the first free player at the market takes.

**Architecture:** Missions stay in `MissionBook`, the one source of truth. A sale only moves `cid` from the seller to the buyer; the listing itself lives in memory (`MarketListings`) and dies with the seller's stay. A courier mission is a book record with `where:"market"` plus `poster` and `cargo`. Every end of a mission passes one hook (`MissionBook.onEnd`). `CourierSettle` listens on that hook: on delivery it hands the cargo to the target's owner, and on any other end it refunds the poster. The market page gets the missions in its state (`MarketView`), and every change is pushed to everyone at that market.

**Tech Stack:** Node.js CommonJS server (`server/**/*.cjs`), ES modules client (`src/**`), `node:test` unit tests in `test-b0/`.

**Spec:** `docs/superpowers/specs/2026-12-10-market-missions-design.md` (builds on `docs/superpowers/specs/2026-12-09-market-design.md`)

## Global Constraints

- Work only in `~/projects/pacman-conquest`. Commit with `git add <named files>` only, never `git add -A`, never `git stash`. Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. After each task: `git push origin HEAD:main`.
- Hexagonal + MVC, SOLID, small files with one responsibility. Use dispatch tables (objects of functions, refusal arrays like `MarketDesk.REFUSALS`), never nested ifs.
- No HTML in JS. Markup lives in `<template>`s in `index.html`. Every player-facing text is a lang key in `src/lang/en/*.js` **and** `src/lang/bg.js`. `KEYS` (`src/lang/index.js`) must cover every key used.
- Every number lives in `src/config/config.json`, read through `src/config/numbers-table.js`.
- Points move only through `wallets.add(cid, delta, reason, ref)`, and every movement happens within one synchronous server turn. Use the new reasons `"missionBuy"`, `"missionSale"`, `"courierPost"`, `"courierRefund"`. The pack changes only through `KitBook`. A seated player's added pieces are also stamped with `kits.giveAt(r, seat, give)`, as `shop.cjs` does.
- A dead hero drops the package (unchanged).
- The swap/sale fee is `feePctOf(held, nums)` (`src/plugins/market/price.js`). The sale fee is `Math.ceil(price * pct / 100)`, using the **seller's** `held`. The fee disappears.
- Courier: target = a square the poster knows (`knowledge.knownOf`), not `kind:"market"`, with an owner (`knowledge.ownerOf(sq) !== null`); the poster's own maze is allowed. Reward ≥ `MISSION_PER_SQUARE × manhattan(market, target)`. Deadline `MISSION_DEADLINE_MS` from posting. Accounts only (`isGuestId` → refused). At most `MARKET_COURIER_MAX` (config `market.courierMax`, 3) open courier missions per poster.
- `mission.maxOpen` counts only the game's own missions (records without `poster`).
- **Ruling (cargo wear):** a courier sends only **full** pieces. In a slot whose current piece is worn (its `left`/`hp` differ from `fresh(CATALOG, type)`), the sendable count is `count - 1`; otherwise it is `count`. The cargo is `{type, count}`, all full, so no worn piece ever leaves a pack or comes back new. This narrows the spec's "pieces go as they are". The peer is told.
- **Ruling (over the cap):** any cargo that does not fit the receiver's cap (`max` of the catalog row) goes back to the poster. Whatever does not fit the poster either is paid to the poster in points at the catalog `price` per piece (`"courierRefund"`). Nothing is lost.
- Only types with a numeric catalog `price` can be sent (the market's `PRICED`).
- Tests: unit only, `node --test test-b0/<file>`. Run the full `node --test test-b0/` once at the end. `admin-relay.test.mjs` already fails (404) before this work; ignore it.

## Review Focus

1. A double click on Buy/Take (two messages in one turn): only the first succeeds, and the second gets `refused.missionGone`. Tests in Task 2 and Task 3.
2. The seller walks out of the market (`joined`) while the listing is up: the listing is gone, buying it is refused, and the package stays the seller's. Test in Task 2.
3. Every courier end other than `delivered` refunds exactly once: `expired`, `noRoom` (lost on a full floor), and an expiry while still waiting at the market. A delivered one never refunds. Tests in Task 4.
4. After a server restart, a courier still waiting at the market (`where:"market"`) is still listed and can still be taken. A sale listing is gone. Test in Task 3 (book reloaded from the memory store).
5. The receiver's pack is full: the surplus goes to the poster, and anything beyond the poster's cap becomes points. Test in Task 4.

---

### Task 1: The book's end hook, game-only spawn cap, window helper

**Files:**
- Modify: `server/mission/mission-book.cjs` (`end`, new `onEnd`)
- Modify: `server/mission/mission-spawn.cjs:68` (the cap)
- Modify: `server/mission/mission-carry.cjs` (`EXPIRE.market`, new `tell`, `takeFirst` uses it)
- Test: `test-b0/mission-book-end.test.mjs` (new), plus a case added to `test-b0/mission-spawn.test.mjs`

**Interfaces:**
- Produces:
  - `MissionBook.onEnd(fn: (ended: {...m, why}) => void): void`. Every successful `end()` calls each listener once, after the delete and in the order they were added. A listener that throws is logged with `onStoreErr` and doesn't stop the others.
  - `MissionCarry.tell(cid: string, m: mission): void` sends `{t:"mission", id, dest:{x,y,label}, reward, left}` (the window `takeFirst` sends today).
  - `MissionCarry.EXPIRE.market = () => {}`.
  - `MissionSpawn.tick` caps on `book.open().filter((m) => !m.poster).length`.

- [ ] **Step 1: Write the failing tests**

```js
// test-b0/mission-book-end.test.mjs
test("onEnd hears every end once, with why", () => {
  const book = loadedBook();             // MissionBook on openStore memory, load({})
  const heard = [];
  book.onEnd((e) => heard.push([e.id, e.why]));
  book.add(mission("a")); book.add(mission("b"));
  book.end("a", "expired"); book.end("a", "expired"); book.end("b", "noRoom");
  assert.deepEqual(heard, [["a", "expired"], ["b", "noRoom"]]);
});
test("a throwing listener does not stop the next", () => { /* two listeners, first throws; second still hears */ });
// mission-spawn.test.mjs, new case:
test("posted missions do not count toward maxOpen", () => {
  // book holds MISSION_MAX_OPEN records with poster:"acc:p"; tick() still spawns one
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test-b0/mission-book-end.test.mjs test-b0/mission-spawn.test.mjs`
Expected: FAIL (`book.onEnd is not a function`, spawn returns null).

- [ ] **Step 3: Implement `onEnd`, the spawn filter, `EXPIRE.market`, and `tell` (with `takeFirst` calling `tell`)**

- [ ] **Step 4: Run the tests and see them pass, plus the existing mission tests**

Run: `node --test test-b0/mission-book-end.test.mjs test-b0/mission-spawn.test.mjs test-b0/mission-carry.test.mjs test-b0/market-desk.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit and push**

```bash
git add server/mission/mission-book.cjs server/mission/mission-spawn.cjs server/mission/mission-carry.cjs test-b0/mission-book-end.test.mjs test-b0/mission-spawn.test.mjs
git commit -m "Market part 2 T1: MissionBook.onEnd, spawn cap counts only game missions, MissionCarry.tell"
git push origin HEAD:main
```

### Task 2: Selling a carried mission

**Files:**
- Create: `server/market/market-listings.cjs`, `server/market/mission-sale.cjs`
- Modify: `server/market/market-stays.cjs` (`cidsAt`), `server/market/market-desk.cjs` (`view`, `tell`, `pushAt`, `refusedState`)
- Test: `test-b0/market-sale.test.mjs` (set up like `market-desk.test.mjs`: real book/carry/wallets/KitBook/stays, fake sockets)

**Interfaces:**
- Consumes: `MissionBook.onEnd`, `MissionCarry.tell` (Task 1).
- Produces:
  - `MarketStays.cidsAt(code): string[]`.
  - `MarketListings`: `put({id, seller, code, price})`, `get(id)`, `ofSeller(cid)`, `drop(id)`, `dropSeller(cid)` (returns the dropped listing or null), `at(code): listing[]`. In memory only.
  - `MarketDesk` constructor takes the new optional `view` (an object with `viewOf(pid, code) => object`, spread into `stateOf`) and `tell` (`(cid, msg) => void`). It gets `pushAt(code)`, which sends `stateOf(cid, code)` to every `stays.cidsAt(code)`, and `refusedState(ws, pid, refused)`, which is the swap's refusal reply, extracted.
  - `MissionSale({book, carry, listings, stays, wallets, desk, heldOf, nums, events, kits})` with:
    - `onSell(ws, {price})` → `{t:"sellMission", price}`
    - `onUnsell(ws)` → `{t:"unsellMission"}`
    - `onBuy(ws, {id, price})` → `{t:"buyMission", id, price}`
- Refusals, in order (first that holds):
  - sell:
    - `refused.marketAway`: no stay, or seated
    - `refused.missionNoPack`: `book.carriedBy(pid)` is not `where:"hand"`
    - `refused.missionPrice`: not an integer ≥ 1
  - buy:
    - `refused.marketAway`
    - `refused.missionGone`: no listing with that id at the buyer's market, or its mission is not `where:"hand"` with `cid === seller`
    - `refused.missionOwn`: buyer is the seller
    - `refused.missionHands`: the buyer already holds one
    - `refused.marketPrice`: the price sent ≠ the listing's price
    - `refused.missionFunds`: the buyer can't pay
- A buy, in one turn:
  1. `wallets.add(buyer, -price, "missionBuy", id)`
  2. `wallets.add(seller, price - fee, "missionSale", id)`
  3. `book.set(id, {cid: buyer})`
  4. `listings.drop(id)`
  5. `carry.tell(buyer, m)`
  6. send the seller `{t:"mission", id, gone:true}` through `tell`
  7. `desk.pushAt(code)`
- On sell, unsell or buy success: `desk.pushAt(code)`. On refusal: `desk.refusedState(ws, pid, key)`.
- On `joined` of a seller: `listings.dropSeller(cid)`, then `pushAt` that listing's code. On `book.onEnd` of a listed id: drop it, then `pushAt`.

- [ ] **Step 1: Write the failing tests** (`test-b0/market-sale.test.mjs`)

```js
test("a sale moves the package and the points, fee off the seller", () => {
  // seller (held 0 → feePct 10) holds mission M (hand, at market "C3"); buyer at "C3" with 500 points
  sale.onSell(seller, { price: 101 });
  sale.onBuy(buyer, { id: M, price: 101 });
  assert.equal(book.get(M).cid, buyer.cid);
  assert.equal(wallets.points(buyer.cid), 500 - 101);
  assert.equal(wallets.points(seller.cid), start + 101 - 11);           // ceil(101*10/100) = 11
  assert.deepEqual(lastOf(buyer, "mission").dest.x, book.get(M).dest.x); // window
  assert.equal(lastOf(seller, "mission").gone, true);
  assert.equal(book.get(M).until, untilBefore);                          // same deadline, reward
});
test("double buy: the second gets refused.missionGone, points moved once", () => {});
test("the seller leaves (joined): the listing is gone, buying it is refused.missionGone", () => {});
test("own listing: refused.missionOwn; buyer with a package: refused.missionHands", () => {});
test("price 0, 1.5, '7': refused.missionPrice; stale price: refused.marketPrice", () => {});
test("unsell takes it back; the mission expires while listed: listing dropped, market pushed", () => {});
test("everyone at the market gets the new state on a listing; a player at another market does not", () => {});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test-b0/market-sale.test.mjs`
Expected: FAIL (cannot find module `mission-sale.cjs`).

- [ ] **Step 3: Implement `MarketStays.cidsAt`, `MarketListings`, the `MarketDesk` additions, and `MissionSale`**

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test-b0/market-sale.test.mjs test-b0/market-desk.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit and push**

```bash
git add server/market/market-listings.cjs server/market/mission-sale.cjs server/market/market-stays.cjs server/market/market-desk.cjs test-b0/market-sale.test.mjs
git commit -m "Market part 2 T2: sell a carried mission at the market"
git push origin HEAD:main
```

### Task 3: Posting and taking a courier mission

**Files:**
- Create: `server/market/kit-gift.cjs`, `server/market/courier.cjs`
- Modify: `src/config/config.json` (`"market"`: add `"courierMax": 3`), `src/config/numbers-table.js` (`MARKET_COURIER_MAX: N("market.courierMax", "plain", 0, 50, "missions", "Most courier missions one player has open at once.")`)
- Test: `test-b0/market-courier.test.mjs`

**Interfaces:**
- Consumes: `MarketDesk.pushAt` / `refusedState` (Task 2), `MissionCarry.tell` (Task 1).
- Produces:
  - `kit-gift.cjs`:
    - `sendable(kit, type): number`: full pieces only, per the wear ruling.
    - `takeFull(kits, pid, type, n): boolean`: removes n full pieces; the slot keeps its current piece's `left`/`hp`; false (nothing changed) when `n > sendable`.
    - `giftTo(kits, pid, type, n): number`: adds `min(n, cap - held)` through `kits.add` and returns how many were given. When `kits.seatOf(pid)` is live, it also calls `kits.giveAt(at.r, at.seat, {type, count: given})`.
  - `Courier({book, kits, wallets, knowledge, homes, stays, desk, carry, nums, clock, newId})` with:
    - `onPost(ws, {dest:{x,y}, type, n, reward})` → `{t:"postCourier", ...}`
    - `onTake(ws, {id})` → `{t:"takeCourier", id}`
  - A courier record: `{id, from:{x,y} (the market square), dest:{x,y}, dist, reward, until: now + MISSION_DEADLINE_MS, where:"market", code: marketCode, cell:null, hint:null, cid:null, seat:null, handUntil:null, poster: pid, cargo:{type, count}}`. The id is unique (for example `"c" + now + "-" + seq`).
- Refusals, in order:
  - post:
    - `refused.marketAway`
    - `refused.marketGuest`: `isGuestId(pid)`
    - `refused.courierMax`: poster's open records ≥ `MARKET_COURIER_MAX`
    - `refused.courierDest`: dest not in `knownOf(pid)`, or a market, or no owner
    - `refused.courierCargo`: type not priced, `n` not an integer ≥ 1, or `n > sendable`
    - `refused.courierReward`: `reward` not an integer, or `< MISSION_PER_SQUARE × dist`
    - `refused.missionFunds`
  - take:
    - `refused.marketAway`
    - `refused.missionGone`: no record `where:"market"` with that id and `code` = the taker's market
    - `refused.missionOwn`: taker is the poster
    - `refused.missionHands`
- A post, in one turn: `wallets.add(pid, -reward, "courierPost", id)`, then `takeFull`, then `book.add(record)`, then `pushAt(code)`.
- A take: `book.set(id, {where:"hand", cid: pid, handUntil: null})`, then `carry.tell(pid, m)`, then `pushAt(code)`. The next room join carries it on through the existing `carryOn`.

- [ ] **Step 1: Write the failing tests** (`test-b0/market-courier.test.mjs`)

```js
test("post: reward and full pieces leave the poster, record waits at the market", () => {
  // poster owns maze B (known), stands at market C3; dist(C3,B) = 2 → min 200; 3 full shields
  courier.onPost(poster, { dest: B, type: "shield", n: 2, reward: 250 });
  const m = book.find((o) => o.poster === poster.cid)[0];
  assert.equal(m.where, "market"); assert.equal(m.reward, 250); assert.deepEqual(m.cargo, { type: "shield", count: 2 });
  assert.equal(wallets.points(poster.cid), start - 250);
  assert.equal(kits.kitOf(poster.cid).pack.find((s) => s.type === "shield").count, 1);
});
test("a worn current piece is never sent: sendable = count - 1", () => {});
test("reward 199 for dist 2: refused.courierReward; guest: refused.marketGuest; 4th open: refused.courierMax", () => {});
test("dest unknown / a market / no owner: refused.courierDest", () => {});
test("take: first free player gets the window; poster: refused.missionOwn; second take: refused.missionGone", () => {});
test("restart: a fresh MissionBook loaded from the same store still lists and lets take the courier", () => {});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test-b0/market-courier.test.mjs`
Expected: FAIL (cannot find module `courier.cjs`).

- [ ] **Step 3: Add the config number, `kit-gift.cjs`, and `Courier`**

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test-b0/market-courier.test.mjs test-b0/market-sale.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit and push**

```bash
git add server/market/kit-gift.cjs server/market/courier.cjs src/config/config.json src/config/numbers-table.js test-b0/market-courier.test.mjs
git commit -m "Market part 2 T3: post and take a courier mission"
git push origin HEAD:main
```

### Task 4: Settling a courier mission (delivery and refund)

**Files:**
- Create: `server/market/courier-settle.cjs`
- Test: `test-b0/courier-settle.test.mjs`

**Interfaces:**
- Consumes: `MissionBook.onEnd` (Task 1), `giftTo` (Task 3).
- Produces: `CourierSettle({book, kits, wallets, knowledge, homes, tell, priceOf})`. Its constructor registers `book.onEnd((e) => this.settle(e))`. `settle` ignores records without `poster`. It uses a table keyed by `e.why === "delivered"`:
  - **delivered:**
    1. `owner = knowledge.ownerOf(grid.at(dest))`.
    2. `given = owner ? giftTo(kits, owner, type, count) : 0`.
    3. `back(poster, count - given)`.
    4. The carrier's pay stays as today (`MissionCarry.deliver` pays `m.reward`, which the poster prepaid).
  - **any other why:** `wallets.add(poster, reward, "courierRefund", id)` and `back(poster, count)`.
  - `back(pid, n)`: `left = n - giftTo(kits, pid, type, n)`. If `left > 0`, `wallets.add(pid, left * price, "courierRefund", id)`.
  - Tell the poster `{t:"courier", id, why}` through `tell`.

- [ ] **Step 1: Write the failing tests**

```js
test("delivered: the target's owner at delivery time gets the cargo; poster gets no refund", () => {});
test("delivered to a seated owner: giveAt stamped with {type, count}", () => {});
test("delivered, target now has no owner: cargo back to poster, reward still the carrier's", () => {});
test("expired while waiting at the market: reward and cargo back once", () => {
  // MissionSweep.sweep(after deadline) → poster points == start, pack == before
});
test("noRoom after a death on a full floor: refunded once", () => {});
test("receiver over the cap: surplus to poster; poster over the cap: price × left in points", () => {});
test("a game mission (no poster) ending changes no wallet", () => {});
```

- [ ] **Step 2: Run them and see them fail**

Run: `node --test test-b0/courier-settle.test.mjs`
Expected: FAIL (cannot find module).

- [ ] **Step 3: Implement `CourierSettle`**

- [ ] **Step 4: Run the tests and see them pass**

Run: `node --test test-b0/courier-settle.test.mjs test-b0/market-courier.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit and push**

```bash
git add server/market/courier-settle.cjs test-b0/courier-settle.test.mjs
git commit -m "Market part 2 T4: courier delivery to the target's owner, refunds on every other end"
git push origin HEAD:main
```

### Task 5: The market view in the state, wiring, lang keys

**Files:**
- Create: `server/market/market-view.cjs`
- Modify: `server/compose/economy.cjs` (build `MarketListings`, `MissionSale`, `Courier`, `CourierSettle`, `MarketView`; pass `view` and `tell` to `MarketDesk`), `server/compose/message-table.cjs` (the five new message types), `src/lang/en/lobby.js`, `src/lang/bg.js`
- Test: `test-b0/market-view.test.mjs`, plus a `buildEconomy` case in `test-b0/market-desk.test.mjs`

**Interfaces:**
- Consumes: `MarketListings` (Task 2), the courier record shape (Task 3).
- Produces: `MarketView({book, listings, knowledge, homes, clock, nums}).viewOf(pid, code)` returns:
  ```
  { missions: [{ id, kind: "sale"|"courier", dest:{x,y,label}, reward, left, price, cargo:{type,count}|null, mine: bool }],
    carrying: { id, dest:{x,y,label}, reward, left, listed: bool } | null,
    targets: [{ x, y, label, dist, min }],          // pid's known owned non-market squares, min = perSquare × dist
    courier: { max, open } }
  ```
  - `price` is 0 for a courier.
  - `mine`: pid is the seller or the poster.
  - `left` is `max(0, until - now)` in ms.
  - Message table entries:
    - `sellMission: (ws, m) => missionSale.onSell(ws, m)`
    - `unsellMission: (ws) => missionSale.onUnsell(ws)`
    - `buyMission: (ws, m) => missionSale.onBuy(ws, m)`
    - `postCourier: (ws, m) => courier.onPost(ws, m)`
    - `takeCourier: (ws, m) => courier.onTake(ws, m)`
  - `buildEconomy` returns `marketListings, missionSale, courier, courierSettle, marketView` as well.
  - Lang keys, English and Bulgarian:
    - `refused.missionNoPack`, `refused.missionPrice`, `refused.missionGone`, `refused.missionOwn`, `refused.missionHands`, `refused.missionFunds`
    - `refused.marketGuest`, `refused.courierMax`, `refused.courierDest`, `refused.courierCargo`, `refused.courierReward`
    - `market.missions`, `market.noMissions`, `market.buy`, `market.takeFree`, `market.unsell`, `market.sell`, `market.sellGet` (`{get}`), `market.courier`, `market.courierSend`, `market.courierMin` (`{min}`), `market.missionLeft` (`{min}`), `market.cargo` (`{count}`, `{name}`)
    - `courier.delivered`, `courier.back` (the poster's notice)

- [ ] **Step 1: Write the failing tests** (`viewOf` lists the sale and courier entries at this market only, `mine` flags, `targets` excludes market/unowned/unknown, and `buildEconomy(...).marketDesk.stateOf` carries `missions`; every new key is in `KEYS` and in `bg.js`)
- [ ] **Step 2: Run them and see them fail.** Run: `node --test test-b0/market-view.test.mjs test-b0/market-desk.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `MarketView` and the wiring; add the lang keys**
- [ ] **Step 4: Run the tests and see them pass.** Run: `node --test test-b0/market-view.test.mjs test-b0/market-desk.test.mjs test-b0/market-sale.test.mjs test-b0/market-courier.test.mjs test-b0/courier-settle.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit and push**

```bash
git add server/market/market-view.cjs server/compose/economy.cjs server/compose/message-table.cjs src/lang/en/lobby.js src/lang/bg.js test-b0/market-view.test.mjs test-b0/market-desk.test.mjs
git commit -m "Market part 2 T5: missions in the market state, wiring, texts"
git push origin HEAD:main
```

### Task 6: The market page: Missions, Sell, Send an artifact

**Files:**
- Modify: `src/app/market/model.js`, `view.js`, `commands.js`, `replies.js`, `wiring.js`, `index.html` (new templates `tpl-market-missions`, `tpl-market-mission`, `tpl-market-sell`, `tpl-market-courier`, plus their place inside `tpl-market`); the styles go next to the existing `.market` rules in `index.html`'s `<style>` (Market T8 block)
- Test: `test-b0/market-app.test.mjs` (new cases)

**Interfaces:**
- Consumes: the `viewOf` fields in `{t:"market"}` (Task 5); the messages `sellMission`, `unsellMission`, `buyMission`, `takeCourier`, `postCourier`; `{t:"courier", id, why}`.
- Produces: the model's `panel()` gains `missions` (rows: `{key, args, action: "buy"|"take"|"unsell"|null, why}`), `sell` (`{can, get}`, where `get = price - Math.ceil(price * feePct / 100)`), and `courier` (`{targets, min, sendable per type, can, why}`).
  - A disabled button carries its reason key, as part 1 does: own listing, not enough points, already carrying, worn piece not counted.
  - `sendable` uses the same full-piece rule as `kit-gift.cjs`. Import one shared pure function. Put `sendable(kit, type, cat)` in `src/plugins/market/cargo.js`, and have `kit-gift.cjs` require it too, so the page and the relay agree.
- Before writing markup, follow the modern-web-guidance skill (forms, a live list, a number input).

- [ ] **Step 1: Write the failing tests**: model cases for the sale row's after-fee amount (price 101, feePct 10 → 90), a disabled Buy when points < price, a disabled Take for one's own courier, the courier `min` following the chosen target, and `sendable` = count − 1 with a worn piece.
- [ ] **Step 2: Run them and see them fail.** Run: `node --test test-b0/market-app.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `cargo.js`, the model, view, commands and replies, and the templates; switch `kit-gift.cjs` to `cargo.js`**
- [ ] **Step 4: Run the tests and see them pass, then run the full suite once.** Run: `node --test test-b0/`. Expected: everything passes except the known `admin-relay.test.mjs` 404.
- [ ] **Step 5: Commit and push**

```bash
git add src/plugins/market/cargo.js server/market/kit-gift.cjs src/app/market/model.js src/app/market/view.js src/app/market/commands.js src/app/market/replies.js src/app/market/wiring.js index.html test-b0/market-app.test.mjs
git commit -m "Market part 2 T6: the market page — missions, sell, send an artifact"
git push origin HEAD:main
```
