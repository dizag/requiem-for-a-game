// portal-app.test.mjs — world-map Task 10: the page side of a portal (no
// DOM, no relay). A fake net, a fake view and a fake app (the session's
// command, close, join and home) drive src/app/portal/controller.js; the
// pure src/app/portal/model.js is read directly.
//  * the model: the side my seat is parked at (the portals layer), the offer
//    once the relay's beyond answer for that side came;
//  * the dispatch on to.whose: closed (to null) -> portalWrap at once (owner 2026-11-28),
//    mine -> own, empty -> enter, foreign -> the choice (ATTACK / TRANSIT /
//    BACK as lang keys) and the pay panel (fee, balance, PAY disabled
//    below the fee);
//  * the transfer: portalOut, the seat out, the stay's points (R12) before
//    the close, the join with via {from, side: opposite, how, fee?};
//  * the owner's notice (R14) and GHOSTS ATTACK -> ownerCmd truceOff;
//  * a death in a foreign square goes home.
import { test } from "node:test";
import assert from "node:assert/strict";
import WORLD from "../src/config/world.json" with { type: "json" };
import { portalModel } from "../src/app/portal/model.js";
import { createPortalController } from "../src/app/portal/controller.js";

const HERE = "MAZE-AAAAAAAA", HOME = "MAZE-HHHHHHHH";
const flush = () => new Promise((r) => setTimeout(r, 0));

// the world as the controller reads it per frame
function frameOf(net, o){
  return { net, code: HERE, home: HOME, seat: 0, opened: true, parked: {}, score: 0, dead: false, ...(o || {}) };
}

function fakes(answer){
  const log = [];
  const net = {
    asked: [],
    beyond(side){ this.asked.push(side); log.push("beyond:" + side); return Promise.resolve(answer); },
    earned(code, gained){ log.push("earned:" + code + ":" + gained); return true; },
    ownerCmd(code, c){ log.push("ownerCmd:" + code + ":" + JSON.stringify(c)); return true; },
  };
  const view = {
    shown: [],
    choice(m){ this.shown.push(["choice", m]); },
    pay(m){ this.shown.push(["pay", m]); },
    notice(m){ this.shown.push(["notice", m]); },
    hide(){ log.push("hide"); },
    note(m){ this.shown.push(["note", m]); },
    unnote(code, seat){ log.push("unnote:" + code + ":" + seat); },
  };
  const app = {
    cmds: [], joins: [], homes: 0, joinAnswer: {}, markets: [], marketAnswer: {},
    cmd(c){ this.cmds.push(c); log.push("cmd:" + c.k); return 7; },
    close(){ log.push("close"); return Promise.resolve(); },
    join(to, via){ this.joins.push({ to, via }); log.push("join:" + to.code); return Promise.resolve(this.joinAnswer); },
    market(to, via){ this.markets.push({ to, via }); log.push("market:" + to.code); return Promise.resolve(this.marketAnswer); },
    home(){ this.homes++; log.push("home"); return Promise.resolve(); },
    ownerNet(){ return net; },
  };
  const ctl = createPortalController({ view, app, world: WORLD });
  return { net, view, app, ctl, log };
}

const FOREIGN = { code: "MAZE-FFFFFFFF", map: "weave-50x70-portals", x: 1, y: 0, whose: "foreign",
                  label: "ann", fee: 100, you: 250 };

test("no offer while not parked", async () => {
  assert.deepEqual(portalModel({ seat: 0, parked: {}, answer: null }, { code: HERE }, WORLD),
                   { at: null, offer: null });
  assert.deepEqual(portalModel({ seat: 0, parked: { 1: "E" }, answer: null }, { code: HERE }, WORLD),
                   { at: null, offer: null }, "another seat parked is not mine");
  const f = fakes({ ...FOREIGN });
  f.ctl.frame(frameOf(f.net));
  f.ctl.frame(frameOf(f.net));
  await flush();
  assert.deepEqual(f.net.asked, []);
  assert.deepEqual(f.view.shown, []);
  assert.deepEqual(f.app.cmds, []);
});

test("the model: parked side, then the offer for that side and square", () => {
  const parked = { 0: "E" };
  assert.deepEqual(portalModel({ seat: 0, parked, answer: null }, { code: HERE }, WORLD),
                   { at: "E", offer: null });
  const answer = { code: HERE, side: "E", to: FOREIGN };
  assert.deepEqual(portalModel({ seat: 0, parked, answer }, { code: HERE }, WORLD),
                   { at: "E", offer: { side: "E", to: FOREIGN } });
  assert.deepEqual(portalModel({ seat: 0, parked, answer: { ...answer, side: "W" } }, { code: HERE }, WORLD).offer,
                   null, "an answer for another side is no offer");
  assert.deepEqual(portalModel({ seat: 0, parked, answer: { ...answer, code: "MAZE-OTHER" } }, { code: HERE }, WORLD).offer,
                   null, "an answer from another square is no offer");
  assert.deepEqual(portalModel({ seat: 0, parked: { 0: "Q" }, answer: null }, { code: HERE }, WORLD).at,
                   null, "a side the world does not have");
});

test("closed portal wraps to the opposite one", async () => {
  const f = fakes(null);
  f.ctl.frame(frameOf(f.net, { parked: { 0: "N" } }));
  await flush();
  f.ctl.frame(frameOf(f.net, { parked: { 0: "N" } }));   // the back's tick has not run yet
  f.ctl.frame(frameOf(f.net, { parked: { 0: "N" } }));
  await flush();
  assert.deepEqual(f.net.asked, ["N"], "beyond asked exactly once for the parking");
  assert.deepEqual(f.app.cmds, [{ k: "portalWrap" }], "portalWrap sent once");
  assert.deepEqual(f.view.shown, [], "no panel for a closed portal");
  assert.deepEqual(f.app.joins, []);
  // back in; a new parking asks again
  f.ctl.frame(frameOf(f.net));
  f.ctl.frame(frameOf(f.net, { parked: { 0: "N" } }));
  await flush();
  assert.deepEqual(f.net.asked, ["N", "N"]);
});

test("back cancels", async () => {
  const f = fakes({ ...FOREIGN });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  assert.equal(f.view.shown.length, 1);
  assert.equal(f.view.shown[0][0], "choice");
  f.ctl.pick("cancel");
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  assert.deepEqual(f.app.cmds, [{ k: "portalBack" }]);
  assert.ok(f.log.includes("hide"), "the view is hidden");
  assert.deepEqual(f.app.joins, [], "no transfer");
  assert.ok(!f.log.includes("close"), "the session stays");
  assert.deepEqual(f.net.asked, ["E"]);
});

test("stay end reports earned", async () => {
  const f = fakes({ ...FOREIGN, whose: "empty" });
  f.ctl.frame(frameOf(f.net, { score: 40 }));            // the entry
  f.ctl.frame(frameOf(f.net, { score: 90 }));
  f.ctl.frame(frameOf(f.net, { score: 130, parked: { 0: "S" } }));
  await flush();
  f.ctl.frame(frameOf(f.net, { score: 130 }));            // the seat is out
  await flush();
  const i = f.log.indexOf("earned:" + HERE + ":90"), c = f.log.indexOf("close");
  assert.ok(i >= 0, "earned 130 - 40 for the stay: " + f.log.join(" "));
  assert.ok(c > i, "earned before the close");
  assert.equal(f.log.filter((e) => e.startsWith("earned:")).length, 1, "once");
  f.ctl.stayEnd();                                        // the leave after: nothing more
  assert.equal(f.log.filter((e) => e.startsWith("earned:")).length, 1, "once per stay");
});

test("a plain leave reports the stay once", () => {
  const f = fakes(null);
  f.ctl.frame(frameOf(f.net, { score: 10 }));
  f.ctl.frame(frameOf(f.net, { score: 25 }));
  f.ctl.stayEnd();
  f.ctl.stayEnd();
  assert.deepEqual(f.log.filter((e) => e.startsWith("earned:")), ["earned:" + HERE + ":15"]);
  // a watcher has no stay
  const g = fakes(null);
  g.ctl.frame(frameOf(g.net, { seat: -1, score: 5 }));
  g.ctl.stayEnd();
  assert.deepEqual(g.log.filter((e) => e.startsWith("earned:")), []);
});

test("empty neighbour enters without a choice", async () => {
  const to = { ...FOREIGN, whose: "empty", fee: undefined, you: undefined };
  const f = fakes(to);
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  assert.deepEqual(f.app.cmds, [{ k: "portalOut" }], "portalOut first");
  assert.deepEqual(f.app.joins, [], "no join before the seat is out");
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));   // not out yet
  assert.deepEqual(f.app.cmds, [{ k: "portalOut" }], "portalOut once");
  f.ctl.frame(frameOf(f.net));                            // out
  await flush();
  assert.equal(f.app.joins.length, 1);
  assert.deepEqual(f.app.joins[0].via, { from: HERE, side: "W", how: "enter" });
  assert.equal(f.app.joins[0].to, to);
  assert.deepEqual(f.view.shown, []);
});

test("own neighbour passes without a choice", async () => {
  const f = fakes({ ...FOREIGN, whose: "mine", fee: undefined, you: undefined });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "N" } }));
  await flush();
  f.ctl.frame(frameOf(f.net));
  await flush();
  assert.equal(f.app.joins.length, 1);
  assert.deepEqual(f.app.joins[0].via, { from: HERE, side: "S", how: "own" });
  assert.deepEqual(f.view.shown, [], "the view is never shown");
});

test("foreign shows the choice", async () => {
  const f = fakes({ ...FOREIGN });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  assert.deepEqual(f.view.shown, [["choice", {
    label: { key: "portal.whose", args: { name: "ann" } },
    buttons: ["attack", "transit", "cancel"],
  }]]);
  assert.deepEqual(f.app.cmds, [], "nothing sent while choosing");
  f.ctl.pick("attack");
  assert.deepEqual(f.app.cmds, [{ k: "portalOut" }]);
  f.ctl.frame(frameOf(f.net));
  await flush();
  assert.equal(f.app.joins.length, 1);
  const { via } = f.app.joins[0];
  assert.equal(via.side, WORLD.opposite.E);
  assert.deepEqual(via, { from: HERE, side: "W", how: "attack" });
});

test("transit asks to pay", async () => {
  const f = fakes({ ...FOREIGN, fee: 100, you: 250 });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "W" } }));
  await flush();
  f.ctl.pick("transit");
  const [kind, m] = f.view.shown.at(-1);
  assert.equal(kind, "pay");
  assert.equal(m.fee, 100);
  assert.equal(m.you, 250);
  assert.equal(m.canPay, true);
  assert.deepEqual(m.label, { key: "portal.fee", args: { fee: 100, you: 250 } });
  assert.deepEqual(m.buttons, ["pay", "cancel"]);
  assert.deepEqual(f.app.cmds, [], "TRANSIT alone sends nothing");
  f.ctl.pick("pay");
  f.ctl.frame(frameOf(f.net));
  await flush();
  assert.equal(f.app.joins.length, 1);
  assert.deepEqual(f.app.joins[0].via, { from: HERE, side: "E", how: "transit", fee: 100 });
});

test("transit: PAY is disabled below the fee", async () => {
  const f = fakes({ ...FOREIGN, fee: 100, you: 60 });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "W" } }));
  await flush();
  f.ctl.pick("transit");
  const [kind, m] = f.view.shown.at(-1);
  assert.equal(kind, "pay");
  assert.equal(m.canPay, false);
  f.ctl.pick("pay");
  f.ctl.frame(frameOf(f.net, { parked: { 0: "W" } }));
  await flush();
  assert.deepEqual(f.app.cmds, [], "nothing is sent");
  assert.deepEqual(f.app.joins, []);
  // BACK on the pay panel cancels
  f.ctl.pick("cancel");
  assert.deepEqual(f.app.cmds, [{ k: "portalBack" }]);
});

test("a refused fee sends the player home with the refusal", async () => {
  const f = fakes({ ...FOREIGN });
  f.app.joinAnswer = { refused: "refused.fee" };
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  f.ctl.pick("transit");
  f.ctl.pick("pay");
  f.ctl.frame(frameOf(f.net));
  await flush(); await flush();
  assert.equal(f.app.homes, 1);
  assert.deepEqual(f.view.shown.at(-1), ["notice", { label: { key: "refused.fee" }, buttons: ["cancel"] }]);
  // owner 2026-12-06: any other refusal goes home too, with its text and
  // the key's args (the room list was a dead end, a carried package was lost)
  const g = fakes({ ...FOREIGN, whose: "empty" });
  g.app.joinAnswer = { refused: "refused.noRound", args: { code: "MAZE-X" } };
  g.ctl.frame(frameOf(g.net, { parked: { 0: "E" } }));
  await flush();
  g.ctl.frame(frameOf(g.net));
  await flush(); await flush();
  assert.equal(g.app.homes, 1);
  assert.deepEqual(g.view.shown.at(-1),
    ["notice", { label: { key: "refused.noRound", args: { code: "MAZE-X" } }, buttons: ["cancel"] }]);
});

test("a join that was not refused opens no home and no notice", async () => {
  const g = fakes({ ...FOREIGN, whose: "empty" });
  g.app.joinAnswer = { refused: "" };
  g.ctl.frame(frameOf(g.net, { parked: { 0: "E" } }));
  await flush();
  g.ctl.frame(frameOf(g.net));
  await flush(); await flush();
  assert.equal(g.app.joins.length, 1);
  assert.equal(g.app.homes, 0);
  assert.ok(!g.view.shown.some(([k]) => k === "notice"));
});

test("owner notice", () => {
  const f = fakes(null);
  f.ctl.onTransit({ t: "transit", code: "MAZE-MINE0001", seat: 2, label: "bob" });
  assert.deepEqual(f.view.shown, [["note", {
    code: "MAZE-MINE0001", seat: 2,
    label: { key: "transit.note", args: { name: "bob" } }, buttons: ["unleash"],
  }]]);
  f.ctl.unleash("MAZE-MINE0001", 2);
  assert.ok(f.log.includes('ownerCmd:MAZE-MINE0001:{"k":"truceOff","seat":2}'), f.log.join(" "));
  f.ctl.onTransit({ t: "transitEnd", code: "MAZE-MINE0001", seat: 2 });
  assert.ok(f.log.includes("unnote:MAZE-MINE0001:2"));
});

// final review: GHOSTS ATTACK keeps the notice until the truceOff lands in
// a tick (the relay's transitOff) or the transit ends — a send is no landing
test("owner notice stays until the truceOff lands", () => {
  const f = fakes(null);
  f.ctl.onTransit({ t: "transit", code: "MAZE-MINE0001", seat: 2, label: "bob" });
  f.ctl.unleash("MAZE-MINE0001", 2);
  assert.ok(f.log.includes('ownerCmd:MAZE-MINE0001:{"k":"truceOff","seat":2}'), f.log.join(" "));
  assert.ok(!f.log.some((x) => x.startsWith("unnote:")), "the send alone hid the notice: " + f.log.join(" "));
  // nothing went out (no socket): the notice stays as well
  const g = fakes(null);
  g.net.ownerCmd = () => false;
  g.ctl.onTransit({ t: "transit", code: "MAZE-MINE0001", seat: 2, label: "bob" });
  g.ctl.unleash("MAZE-MINE0001", 2);
  assert.ok(!g.log.some((x) => x.startsWith("unnote:")), "an unsent GHOSTS ATTACK hid the notice");
  // the relay says it landed: the notice goes
  f.ctl.onTransit({ t: "transitOff", code: "MAZE-MINE0001", seat: 2, tick: 40 });
  assert.ok(f.log.includes("unnote:MAZE-MINE0001:2"), f.log.join(" "));
});

test("death in a foreign square goes home", () => {
  const f = fakes(null);
  f.ctl.frame(frameOf(f.net, { code: "MAZE-FFFFFFFF" }));
  assert.equal(f.ctl.died(), true);
  assert.equal(f.app.homes, 1, "the controller asks to open the home square");
  const g = fakes(null);
  g.ctl.frame(frameOf(g.net, { code: HOME }));
  assert.equal(g.ctl.died(), false, "a death at home keeps today's path");
  assert.equal(g.app.homes, 0);
});

test("away: parked or on the way out", async () => {
  const f = fakes({ ...FOREIGN, whose: "empty" });
  f.ctl.frame(frameOf(f.net));
  assert.equal(f.ctl.away(), false);
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  assert.equal(f.ctl.away(), true);
  await flush();
  f.ctl.frame(frameOf(f.net));                            // out, the transfer runs
  assert.equal(f.ctl.away(), true, "out of the board until the next room");
  await flush();
  assert.equal(f.ctl.away(), false);
});

// Market T7: whose:"market" -> portalOut, then app.market (never app.join)
test("a market neighbour: no panel, portalOut, then app.market with via how market", async () => {
  const f = fakes({ ...FOREIGN, whose: "market", fee: undefined, you: undefined });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  assert.deepEqual(f.view.shown, [], "no panel");
  assert.deepEqual(f.app.cmds, [{ k: "portalOut" }]);
  f.ctl.frame(frameOf(f.net));
  await flush(); await flush();
  assert.equal(f.app.markets.length, 1);
  assert.equal(f.app.markets[0].to.code, FOREIGN.code);
  assert.deepEqual(f.app.markets[0].via, { from: HERE, side: "W", how: "market" });
  assert.deepEqual(f.app.joins, [], "join is not called");
  assert.equal(f.app.homes, 0);
});

test("a refused market entry sends the player home with the refusal", async () => {
  const f = fakes({ ...FOREIGN, whose: "market" });
  f.app.marketAnswer = { refused: "refused.marketIn" };
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" } }));
  await flush();
  f.ctl.frame(frameOf(f.net));
  await flush(); await flush();
  assert.equal(f.app.homes, 1);
  assert.deepEqual(f.view.shown.at(-1), ["notice", { label: { key: "refused.marketIn" }, buttons: ["cancel"] }]);
});

test("a market square before my first maze (owned === false) is closed: wrap", async () => {
  const f = fakes({ ...FOREIGN, whose: "market" });
  f.ctl.frame(frameOf(f.net, { parked: { 0: "E" }, owned: false }));
  await flush();
  assert.deepEqual(f.app.cmds, [{ k: "portalWrap" }]);
  assert.deepEqual(f.app.markets, []);
});
