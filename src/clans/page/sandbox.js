// sandbox.js — the clans page's sandbox mode (clans.html?sandbox=1, or no
// ticket): made-up players, one clans desk, all in this browser
// (design-clans.md, „Пясъчник“). It wires the desk to the browser store,
// the fake wallet and the fake link, keeps a model per player and shows the
// chosen one.
import CFG from "../../config/clans.json" with { type: "json" };
import { createClanDesk } from "../host/clan-desk.js";
import { localClanStore } from "../store/local-store.js";
import { createFakeWallet } from "../sandbox/fake-wallet.js";
import { createFakeStats } from "../sandbox/fake-stats.js";
import { createFakeKits } from "../sandbox/fake-kits.js";
import { createFakeHub, createFakeLink } from "../link/fake-link.js";
import { newPlayer, receive, screen } from "./model.js";
import { createCommands } from "./commands.js";
import { createView } from "./view.js";

export function startSandbox(doc, storage){
  const SB = CFG.sandbox;
  const wallet = createFakeWallet(storage, SB.walletKey, SB.startPoints);
  const stats = createFakeStats(storage, SB.statsKey);
  const kits = createFakeKits(storage, SB.kitsKey, SB.startKit);
  const hub = createFakeHub();
  const desk = createClanDesk({
    store: localClanStore(storage, SB.storeKey),
    cfg: CFG,
    now: () => Date.now(),
    newId: () => "c-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    send: hub.send,
    wallet,
    stats,
    kits,
  });

  let current = SB.players[0].id;
  const models = {};
  const links = {};
  let view = null;

  const draw = () => view.render(screen(models[current], current, CFG, wallet.balance(current)), current, SB.players);

  for (const p of SB.players){
    models[p.id] = newPlayer();
    links[p.id] = createFakeLink(hub, desk, p.id, (msg) => {
      receive(models[p.id], msg, CFG);
      if (p.id === current) draw();
    });
  }

  // page-only actions (no message of their own to the desk)
  const page = {
    // switching player also asks for a fresh clan list (others may have
    // founded clans meanwhile)
    playAs: (id) => { current = id; draw(); links[id].send({ t: "clanFind" }); },
    // the relay's part, played by hand: the player earns a transit fee, then
    // the relay tells the desk, which takes the clan's cut
    fakeFee: () => {
      wallet.move(current, SB.feeTest, "fee");
      desk.handle("relay", { t: "clanFee", who: current, n: SB.feeTest });
      draw();
    },
    // the game's part: the player delivered a package to the maze of the
    // next made-up player (the clan trial counts it when that one is a
    // member); a fresh read shows the new counts in the clan list
    fakeDelivery: () => {
      const i = SB.players.findIndex((p) => p.id === current);
      stats.add(current, SB.players[(i + 1) % SB.players.length].id);
      links[current].send({ t: "clanFind" });
    },
    reset: () => {
      wallet.reset();
      stats.reset();
      kits.reset();
      storage.removeItem(SB.storeKey);
      doc.defaultView.location.reload();
    },
  };

  const cmd = createCommands({
    send: (msg) => links[current].send(msg),
    read: (name) => view.read(name),
    clear: (name) => view.clear(name),
    page,
  });
  view = createView(doc, cmd.run);
  view.mode("sandbox");
  view.fakeFeeHint(SB.feeTest);
  // a fresh sandbox starts with a few clans, each founded by one of the
  // sandbox players through the desk like any other, so the clan list is not
  // empty; switch to that leader to approve a join ask
  function seed(){
    if (storage.getItem(SB.storeKey)) return;
    for (const c of SB.seedClans){
      desk.hello(c.leader, SB.players.find((p) => p.id === c.leader).nick);
      desk.handle(c.leader, { t: "clanCreate", name: c.name, tag: c.tag });
      desk.handle(c.leader, { t: "clanEdit", notice: c.notice, ...c.terms });
    }
  }
  seed();
  for (const p of SB.players) links[p.id].hello(p.nick);
  draw();
}
