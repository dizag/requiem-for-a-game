// message-table.cjs — messageTable: the composition root's builder of the
// socket message handlers MessageRouter takes (before, guard, table).
/* SOLID split Task 14: one handler per message type, each a call into the
   part that owns it; MessageRouter keeps the order. home is handled before
   the swap guard (SnapJudge.swapDrops); every other type after it, as
   before. O, XC, K and X take the raw message (buf). */
"use strict";

function messageTable({ worldQueries, snapJudge, outcomes, ownerCommands, portal, transits,
                        joinFlow, lockstep, frameRelay, profileQueries, accountDesk,
                        missionReports, shop, ownerFees, ownerTempo, ownerBait, marketDesk, missionSale, courier, clanSide = { table: {} },
                        linkSide = { table: {} }, nickDesk = { onNick: () => {} }, portalPair = { onNear: () => {} } }) {
  return {
    // Фаза A / world-map Task 6: {t:"home"} -> the CID's home square
    before: { home: (ws) => worldQueries.onHome(ws) },
    // Siege Task 18 fix round 1: the old lock's frames after siegeNow
    guard: (ws, m) => snapJudge.swapDrops(ws, m),
    table: {
      snap: (ws, m) => snapJudge.onSnap(ws, m),
      // Task 8 (net §6.5): the win is the outcome {t:"O", tick, r:{k:"conquered"}, h}
      O: (ws, m, buf) => outcomes.onOutcome(ws, m, buf),
      XC: (ws, m, buf) => ownerCommands.onXC(ws, m, buf),
      // economy Task 6: a mission report {t:"K", tick, r, h} (MissionReports)
      K: (ws, m, buf) => missionReports.onReport(ws, m, buf),
      // economy Task 9: the shop's state and a purchase (Shop)
      shop: (ws) => shop.onShop(ws),
      buy: (ws, m) => shop.onBuy(ws, m),
      // Market T6: entering the market, its state, a swap (MarketDesk)
      marketIn: (ws, m) => marketDesk.onMarketIn(ws, m),
      market: (ws) => marketDesk.onMarket(ws),
      swap: (ws, m) => marketDesk.onSwap(ws, m),
      // Market part 2 T5: mission sale and courier missions (MissionSale, Courier)
      sellMission: (ws, m) => missionSale.onSell(ws, m),
      unsellMission: (ws) => missionSale.onUnsell(ws),
      buyMission: (ws, m) => missionSale.onBuy(ws, m),
      postCourier: (ws, m) => courier.onPost(ws, m),
      takeCourier: (ws, m) => courier.onTake(ws, m),
      // clans part 1: clanHello, clanFind and every player clan action (ClanSide)
      ...clanSide.table,
      // economy Task 12: an owner's transit fee {t:"fee", code, fee} (OwnerFees)
      fee: (ws, m) => ownerFees.onFee(ws, m),
      // maze tempo Task 5: an owner's tempo slider {t:"tempo", code[, v]} (OwnerTempo)
      tempo: (ws, m) => ownerTempo.onTempo(ws, m),
      // ghost-command Task 4: an owner's bait {t:"bait", code, type, x, y | clear} (OwnerBait)
      bait: (ws, m) => ownerBait.onBait(ws, m),
      // world-map Task 8: what is past a portal; the player's map
      beyond: (ws, m) => portal.onBeyond(ws, m),
      // the two ends of a passage light up together {t:"near", sides} (PortalPair)
      near: (ws, m) => portalPair.onNear(ws, m),
      map: (ws) => worldQueries.onMap(ws),
      // world-map Task 9: the wallet — points of a stay in, the balance out
      earned: (ws, m) => transits.onEarned(ws, m),
      wallet: (ws) => worldQueries.onWallet(ws),
      // containers-login Task 5: the asking account's own profile (guest: null)
      profile: (ws) => profileQueries.onProfile(ws),
      // containers-login Task 8: login and logout over the socket (AccountDesk)
      auth: (ws, m) => accountDesk.onAuth(ws, m),
      logout: (ws) => accountDesk.onLogout(ws),
      // players-admin Task 5: the player's own nickname, kept on the relay (NickDesk)
      nick: (ws, m) => nickDesk.onNick(ws, m),
      // SOLID split Task 13: join and create (JoinFlow, a chain of steps)
      join: (ws, m) => joinFlow.onJoin(ws, m),
      create: (ws, m) => joinFlow.onCreate(ws, m),
      // SOLID split Task 10: start, resume, leave (Lockstep); X and the
      // input frames I, N, F, H, p (FrameRelay)
      start: (ws, m) => lockstep.onStart(ws, m),
      resume: (ws, m) => lockstep.onResume(ws, m),
      leave: (ws, m) => lockstep.onLeave(ws, m),
      X: (ws, m, buf) => frameRelay.onX(ws, m, buf),
      I: (ws, m) => frameRelay.onI(ws, m),
      N: (ws, m) => frameRelay.onN(ws, m),
      F: (ws, m) => frameRelay.onF(ws, m),
      H: (ws, m) => frameRelay.onH(ws, m),
      p: (ws, m) => frameRelay.onP(ws, m),
      // UDP plan: the frame channel's signalling, rtc-offer / rtc-ice / rtc-close (link-side.cjs)
      ...linkSide.table,
    },
  };
}

module.exports = { messageTable };
