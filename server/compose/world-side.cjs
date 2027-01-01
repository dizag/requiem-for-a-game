// world-side.cjs — buildWorldSide: the composition root's builder of the
// world-map side of one relay — the home squares, the records of the
// conquered mazes, who knows which squares, who plays now (SeatQueries),
// the change of hands (Conquest), the transits, the owner's commands, the
// cooldowns and the checks of a way in (PortalEntry).
/* SOLID split Task 14: this block of startServer moved here as it was,
   in the same order, so net-server.js stays a short composition root. It
   is called once per relay, from startServer, at the same point; each
   RelayEvents subscription follows the instance it targets, before any
   emit (nothing here emits while building). It reads no environment: the
   values come in `cfg`. */
"use strict";
const crypto = require("crypto");
const NewCore = require("../../src/core/index.js");
const RelayNumbers = require("../../src/config/relay-numbers.cjs");
const { cidTag, storeErr } = require("../util.cjs");
const { sendX } = require("../protocol/wire.cjs");
const { isRelayOnly } = require("../rooms/lockstep.cjs");
const { SeatQueries } = require("../rooms/seat-queries.cjs");
const { MazeRecords } = require("../world/maze-records.cjs");
const { HomeSquares } = require("../world/home-squares.cjs");
const { Conquest } = require("../world/conquest.cjs");
const { HueBook } = require("../world/hue-book.cjs");
const { MapKnowledge } = require("../world/map-knowledge.cjs");
const { OwnerAlerts } = require("../world/owner-alerts.cjs");
const { WalletTeller } = require("../world/wallet-teller.cjs");
const { Cooldowns } = require("../transit/cooldowns.cjs");
const { Transits } = require("../transit/transits.cjs");
const { PortalEntry } = require("../portal/portal-entry.cjs");
const { PortalPair } = require("../portal/portal-pair.cjs");
const { ClanMates } = require("../clans/clan-mates.cjs");
const { ownerStatsOf } = require("../portal/owner-stats.cjs");
const { OwnerCommands } = require("../owner/owner-commands.cjs");
const { tempoOf, tempoBase } = require("../../src/config/tempo.js");

// maze tempo Task 7: a square's final tempo percent (the map and the portal show it)
const tempoOfSq = (sq) => tempoOf(sq.form, sq.tempo);

// cfg: { world, notAttack, relayOnly, xcTtl, cmdMax, xcHoldMs, coolMs, feeOf, nearKeepMs, nearGapMs }
// profiles: the accounts' ProfileBook (economy Task 13: the portal's owner stats)
function buildWorldSide({ events, clock, timeline, registry, store, wallets, roomMaps, clients, profiles,
                          cfg }) {
  let xcSeq = 0;             // XC ids, unique per relay
  /* World-map Task 6: НАЧАЛНИЯТ ЛАБИРИНТ е квадрат от световната мрежа
     (relay-world.cjs). {t:"home"} поставя CID-а (grid.place: същият
     квадрат, докато го държи); семето, кодът и формата са на квадрата.
     Мрежата, записите и познатите квадрати минават през контролера
     (relay-store.cjs): всяка промяна се праща без чакане (играта никога
     не чака диска); при старт всичко се зарежда преди listen. */
  // a player's colour square, set once at its first placed home
  const hues = new HueBook({ store, onStoreErr: storeErr, tagOf: cidTag });
  const homes = new HomeSquares({ store, world: cfg.world, rnd: () => crypto.randomInt(2 ** 31),
                                  onStoreErr: storeErr, claimHue: (cid, sq) => hues.claim(cid, sq),
                                  addKnown: (cid, x, y) => events.emit("homeKnown", cid, x, y) });
  const records = new MazeRecords({ store, homeMax: RelayNumbers.HOME_MAX, onStoreErr: storeErr,
                                    homeSq: (cid) => homes.homeSq(cid) });
  // remote command Task 1: the live attackers of a maze's room (conquests is built below)
  const attackersInRoom = (code) => {
    const r = registry.get(code);
    return (!r || r.sleeping) ? 0 : conquests.attackersIn(r) + conquests.attackersAway(r);
  };
  // clans part 2: the clans' frame colours (cid -> "#rrggbb"), as ClanSide
  // last sent them; a change repaints every map
  let clanFrames = new Map();
  events.on("clanFrames", (m) => { clanFrames = m; knowledge.pushAll(); });
  const knowledge = new MapKnowledge({ homes, records, store, world: cfg.world, onStoreErr: storeErr,
                                       tagOf: cidTag, tempoOf: tempoOfSq, normalOf: (sq) => tempoBase(sq.form), hues,
                                       attackersOf: (code) => attackersInRoom(code),
                                       frameOf: (cid) => clanFrames.get(cid) || null,
                                       socketsOf: (cid) => [...clients()].filter((c) => c.cid === cid) });
  // a placed home square becomes known (HomeSquares emits, MapKnowledge
  // listens: no cycle); subscribed before load and listen, so before any placeHome
  events.on("homeKnown", (cid, x, y) => knowledge.addKnown(cid, x, y));
  // who plays now: no state and no collaborators, so it is built first
  const seatQueries = new SeatQueries();
  // a maze changes hands; its lost/owned notices go out as "tellCid", which
  // goes to transits.toCid (Transits, built after it, is the higher one)
  const conquests = new Conquest({ records, homes, knowledge, timeline, events,
                                   seatLive: (r, i) => seatQueries.seatLive(r, i),
                                   notAttack: cfg.notAttack, tagOf: cidTag, roomMaps,
                                   createWorld: NewCore.createWorld });
  const transits = new Transits({ wallets, records, homes, knowledge, events, timeline,
                                  seatAttacks: (r, i) => conquests.seatAttacks(r, i),
                                  attackersIn: (r) => conquests.attackersIn(r), tagOf: cidTag,
                                  clients });
  events.on("tellCid", (cid, msg) => transits.toCid(cid, msg));
  // owner 2026-12-19: a player's page hears its balance, on every move
  new WalletTeller({ events, wallets, toCid: (cid, msg) => transits.toCid(cid, msg) });
  // the end of a siege: the owner hears alert n 0 and gets a fresh map
  new OwnerAlerts({ events, toCid: (cid, msg) => transits.toCid(cid, msg),
                    pushMap: (cid) => knowledge.pushMap(cid) });
  // Task 6: a seat out (Seats, Lockstep) may leave an owned maze defended
  events.on("seatOut", (e) => conquests.noteOut(e));
  // the owner's commands (XC); its constructor subscribes "transitEnded"
  // (a queued command aimed at an ended transit dies with it)
  const ownerCommands = new OwnerCommands({ transits, events, clock, xcHoldMs: cfg.xcHoldMs,
                                            xcTtl: cfg.xcTtl, cmdMax: cfg.cmdMax,
                                            seatLive: (r, i) => seatQueries.seatLive(r, i),
                                            reserved: (r, s, ws) => seatQueries.reserved(r, s, ws),
                                            timeline, registry, sendX,
                                            relayOnly: (c) => isRelayOnly(cfg.relayOnly, c),
                                            nextXcId: () => ++xcSeq });
  const cooldowns = new Cooldowns({ clock, min: RelayNumbers.COOL_MIN, max: RelayNumbers.COOL_MAX,
                                    coolMs: cfg.coolMs, records, timeline,
                                    seatAttacks: (r, i) => conquests.seatAttacks(r, i),
                                    attackersIn: (r) => conquests.attackersIn(r) });
  // clans part 2: clanmates of a full clan (ClanSide tells "clanTeams")
  const clanMates = new ClanMates({ events });
  const portal = new PortalEntry({ homes, records, knowledge, wallets, feeOf: cfg.feeOf,
                                   mates: (a, b) => clanMates.mates(a, b),
                                   world: cfg.world, notAttack: cfg.notAttack,
                                   statsOf: ownerStatsOf({ profiles, records }), tempoOf: tempoOfSq });
  // the two ends of a passage light up together
  const portalPair = new PortalPair({ homes, rooms: registry, world: cfg.world, clock,
                                      keepMs: cfg.nearKeepMs, gapMs: cfg.nearGapMs });
  return { homes, hues, records, knowledge, seatQueries, conquests, transits, ownerCommands, cooldowns,
           portal, portalPair };
}

module.exports = { buildWorldSide };
