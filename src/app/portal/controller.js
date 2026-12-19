// src/app/portal/controller.js — world-map Task 10: the page side of a
// portal (spec "Минаването"; Rulings R2, R3, R6, R7, R12, R14).
//
// Driven by frame(r) once per drawn frame, r = {net, code, home, seat,
// opened, parked, score, dead}: the session's net, the room's square code,
// my home square's code, owned (I have taken my maze), my seat, the portals layer's parked map, my
// hero's score, the net's death. No DOM, no time: the view and the app are
// injected (hexagonal ports).
//   o.view: choice(m) / pay(m) / notice(m) / hide() / note(m) / unnote(code, seat)
//   o.app:  cmd(c) -> truthy when it went out; close() -> Promise (the
//           session's leave); join(to, via) -> Promise of {refused?: key, args?};
//           market(to, via) -> Promise of {refused?: key} (Market T7: a market
//           square is opened, not joined); home() -> Promise (open my home square); ownerNet() -> a net
//           with ownerCmd (the room's or the lobby's socket)
//   o.world: src/config/world.json
//
// A parking (my seat parked at a side) asks net.beyond(side) once; the
// answer is dispatched on to.whose: closed (to null) -> portalWrap at once,
// no panel (owner 2026-11-28: the tunnel to the opposite portal of this
// maze); owned === false (owner 2026-12-05: no other maze before I have
// taken my first) is closed too, whatever the answer; mine -> own; empty -> enter; foreign -> the choice:
// ATTACK, TRANSIT (the pay panel: PAY only with you >= fee, then a transit
// with via.fee) or BACK (portalBack).
// The transfer: portalOut (resent until it goes out), the seat out (a
// frame with my seat no longer parked), the stay's points (net.earned,
// R12) before the close, then the join of to.code with via {from, side:
// opposite, how, fee?}. A refused answer (any key) opens my home square
// with the refusal; an unrefused join keeps the join's own path.
// stayEnd(): the stay's points, once per stay (the app calls it on every
// leave and outcome; the transfer calls it before its close).
// notice(key): the notice panel with a lang key (seat states Task 4: the
// room of a refused return is gone, I am home), only when no panel is up.
// The owner's notice (R14): transit -> note; transitOff (my truceOff landed)
// or transitEnd -> unnote; GHOSTS ATTACK only sends the truceOff.
// died(): a death outside my home square opens the home square (spec
// "Смърт"); at home -> false (today's path).
import { portalModel, choiceOf, payOf, noticeOf, noteOf, viaOf } from "./model.js";

function createPortalController(o){
  const view = o.view, app = o.app, world = o.world;
  let phase = "idle";
  let last = null;          // the last frame's readout
  let answer = null;        // {code, side, to} for the current parking
  let ask = 0;              // the parking's number (a late answer is dropped)
  let want = null;          // a command still to go out: {c, sent}
  let move = null;          // the transfer under way: {side, to, how, from}
  let stay = null;          // {net, code, base, score, done}

  // ---- the stay (R12): my score gained between entry and leave ----
  function trackStay(r){
    if (!r.net || !r.opened || !(r.seat >= 0) || !r.code) return;
    if (stay && stay.net === r.net && stay.code === r.code){
      if (!stay.done) stay.score = r.score | 0;
      return;
    }
    stay = { net: r.net, code: r.code, base: r.score | 0, score: r.score | 0, done: false };
  }
  function stayEnd(){
    if (!stay || stay.done) return;
    const brought = gained();
    stay.done = true;
    stay.net.earned(stay.code, brought);
  }

  // owner 2026-12-19: what the running stay has brought so far (the points line)
  const gained = () => (stay && !stay.done ? Math.max(0, stay.score - stay.base) : 0);

  // ---- commands that must go out (the lock may refuse one for a tick) ----
  function send(c){ want = { c, sent: false }; flush(); }
  function flush(){
    if (want && !want.sent) want.sent = !!app.cmd(want.c);
  }

  function back(){
    view.hide();
    phase = "back";
    send({ k: "portalBack" });
  }
  // a closed exit (owner 2026-11-28): the classic tunnel, out of the
  // opposite portal of this maze; the same "back" phase as portalBack
  function wrap(){
    view.hide();
    phase = "back";
    send({ k: "portalWrap" });
  }
  function transfer(side, to, how){
    view.hide();
    move = { side, to, how, from: last.code };
    phase = "out";
    send({ k: "portalOut" });
  }
  // the seat is out: points, close, the neighbour
  async function onward(){
    const m = move;
    phase = "moving"; want = null;
    stayEnd();
    try {
      await app.close();
      const res = (await GO[Object.hasOwn(GO, m.how) ? m.how : "default"](m.to, viaOf(world, m.from, m.side, m.to, m.how))) || {};
      await REFUSED[Object.hasOwn(REFUSED, res.refused || "") ? res.refused || "" : "other"](res.refused, res.args);
    } finally {
      if (phase === "moving") phase = "idle";
      move = null; answer = null;
    }
  }
  // Market T7: the way on by how: a market is opened, any other square joined
  const GO = { market: (to, via) => app.market(to, via), default: (to, via) => app.join(to, via) };
  // a refusal of the transfer's join (R12; owner 2026-12-06: any refusal,
  // not only fee / funds): my home square opens with the reason. The seat
  // is already out of the old room, so the room list was a dead end; a
  // carried package comes home too (the relay holds it "in hand" until my
  // next join, MissionCarry). "" = no refusal: the join's own path.
  const home = async (key, args) => { await app.home(); phase = "idle"; view.notice(noticeOf(key, args)); };
  const REFUSED = { "": () => undefined, other: home };

  // the dispatch on to.whose (closed: no neighbour)
  const WHOSE = {
    closed:  () => wrap(),
    mine:    (side, to) => transfer(side, to, "own"),
    empty:   (side, to) => transfer(side, to, "enter"),
    market:  (side, to) => transfer(side, to, "market"),
    foreign: (side, to) => { phase = "choice"; view.choice(choiceOf(to)); },
  };
  const whoseOf = (to) => to === null || to === undefined ? "closed"
    : Object.hasOwn(WHOSE, to.whose) ? to.whose : "closed";

  function model(){
    return portalModel({ seat: last.seat, parked: last.parked, answer }, { code: last.code }, world);
  }
  function onAnswer(n, code, side, to){
    if (n !== ask || phase !== "ask" || !last) return;
    // owner 2026-12-05: not mine yet -> every exit is closed
    const open = last.owned !== false && to !== undefined;
    answer = { code, side, to: open ? to : null };
    const m = model();
    if (!m.offer) return;
    WHOSE[whoseOf(m.offer.to)](m.offer.side, m.offer.to);
  }
  function askFor(side){
    phase = "ask"; answer = null;
    const n = ++ask, code = last.code;
    const net = last.net;
    Promise.resolve(net && net.beyond ? net.beyond(side) : null)
      .then((to) => onAnswer(n, code, side, to), () => onAnswer(n, code, side, null));
  }

  // ---- per frame, by phase ----
  const unparked = () => { view.hide(); phase = "idle"; answer = null; want = null; };
  const FRAME = {
    idle:   (m) => { if (m.at !== null) askFor(m.at); },
    ask:    (m) => { if (m.at === null){ phase = "idle"; answer = null; } },
    choice: (m) => { if (m.at === null) unparked(); },
    pay:    (m) => { if (m.at === null) unparked(); },
    back:   (m) => { if (m.at === null){ phase = "idle"; answer = null; want = null; } else flush(); },
    out:    (m, r) => { if (m.at === null || r.dead) onward(); else flush(); },
    moving: () => undefined,
  };
  function frame(r){
    if (!r) return;
    last = r;
    trackStay(r);
    FRAME[phase](model(), r);
  }

  // ---- the panels' buttons ----
  const PICK = {
    idle:    { cancel: () => view.hide() },
    choice:  {
      attack:  () => transfer(answer.side, answer.to, "attack"),
      transit: () => { phase = "pay"; view.pay(payOf(answer.to)); },
      cancel:  () => back(),
    },
    pay:     {
      pay:     () => { if (payOf(answer.to).canPay) transfer(answer.side, answer.to, "transit"); },
      cancel:  () => back(),
    },
  };
  function pick(id){
    const p = PICK[phase];
    if (p && Object.hasOwn(p, id)) p[id]();
  }

  // ---- the owner (R14): a transit through my maze, GHOSTS ATTACK ----
  const TRANSIT = {
    transit:    (m) => view.note(noteOf(m)),
    transitEnd: (m) => view.unnote(m.code, m.seat),
    // final review: my truceOff landed in a tick (the relay stamped it)
    transitOff: (m) => view.unnote(m.code, m.seat),
  };
  function onTransit(m){
    if (m && Object.hasOwn(TRANSIT, m.t)) TRANSIT[m.t](m);
  }
  // the notice stays until the truceOff lands (transitOff) or the transit
  // ends (transitEnd): a send that is dropped or never left changes nothing
  function unleash(code, seat){
    const net = app.ownerNet();
    if (net) net.ownerCmd(code, { k: "truceOff", seat });
  }

  // ---- a death (spec "Смърт"): outside my home square -> home ----
  const DIED = {
    true:  () => { app.home(); return true; },
    false: () => false,
  };
  function died(){
    return DIED[!!last && !!last.code && last.code !== last.home]();
  }

  // my hero is off the board for the portal (parked, or on the way out):
  // not a death for the loop
  const away = () => phase === "out" || phase === "moving" || (!!last && model().at !== null);

  // seat states Task 4: a line over my maze (a refused return sent me home)
  // Market T8: and the args of a refused exit from the market page
  const notice = (key, args) => { if (phase === "idle") view.notice(noticeOf(key, args)); };

  // desktop mode Task 7: the Esc chain's closer — an open choice / pay panel, closed as its CANCEL
  const isOpen = () => phase === "choice" || phase === "pay";
  const close = () => pick("cancel");

  return { frame, pick, stayEnd, gained, onTransit, unleash, died, away, notice, isOpen, close };
}

export { createPortalController };
