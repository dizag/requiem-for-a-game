// src/adapters/net-relay/catchup.js — ESM port of net-catchup.js (B0 T12).
// The UMD factory body is moved verbatim into makeCatchup(PacCore): the core
// is injected, never imported (the adapter does not import src/core).
// B0 T12 additions (marked) follow the moved body: createRowFeed (the
// watcher/joiner input rows without a world), splitBundle and replayBundle.
// net-catchup.js — late-join v1 (P3-lite): пренос на състояние от архива.
// ДВЕТЕ страни на transfer-а, общ UMD (node + browser):
//  buildBundle(room, PacCore, opts) — страната на релето. От r.arch строи
//    снапшот на T0 + опашка-кодове до последно напълно покрития тик.
//    Непълен архив (дупка под покритието на ЖИВА седалка) = отказ. Никакви
//    измислени нули: записаният код минава такъв, какъвто е. Нулата се
//    допуска само където НИМА запис — като реплика на V-потока, който
//    останалите реално са получили (обявено правило, не нагаждане).
//    Празният прозорец (r.vac) отговаря САМО на «героят на сцената ли е» и
//    слива отделно чрез tl; той не преразказва входовете. Еталонът (hs) се
//    строи по същите истински кодове, затова кръстоската на закъснелия е
//    око, а не самопотвърждаване.
//  createWatcher(opts) — страната на закъснелия. Свят от seed, restore на
//    снапа, cascade-преиграване на опашката, после live-догонване по
//    пълни редове. На ЕДНАКВИ тикове сравнява tickHash с H-записите;
//    хванат разминаване = flagged, не се кърпи (страницата излиза).
// Правило за тъмно тестово измерване: всяка проверка брои cmp; сляп
// наблюдател (cmp=0) е ЧЕРВЕН резултат, не зелен.
// The parts live next to this file (split by job; this file keeps the
// exports): catchup-rules (cqAutoStart, kindOf, unpackRules, splitBundle),
// catchup-archive + catchup-stage + catchup-bundle (buildBundle),
// catchup-watcher (createWatcher), catchup-chain (createChainLoader),
// catchup-rowfeed (createRowFeed), catchup-replay (replayBundle).
import * as rules from "./catchup-rules.js";
import * as bundle from "./catchup-bundle.js";
import * as watcher from "./catchup-watcher.js";
import * as chain from "./catchup-chain.js";
import * as rowfeed from "./catchup-rowfeed.js";
import * as replay from "./catchup-replay.js";

export function makeCatchup(PacCore) {
  const createWatcher = (opts) => watcher.createWatcher(opts, PacCore);
  const { cqAutoStart, unpackRules, splitBundle } = rules;
  const { buildBundle } = bundle, { createChainLoader } = chain;
  const { createRowFeed } = rowfeed, { replayBundle } = replay;
  return { buildBundle, createWatcher, createChainLoader, cqAutoStart,
           unpackRules, createRowFeed, splitBundle, replayBundle };
}

// The parts that need no injected core (buildBundle takes its Core as a
// parameter; replayBundle takes the caller's world). createWatcher needs
// makeCatchup(Core) or opts.world/opts.PacCore.
const PURE = makeCatchup(null);
export const { buildBundle, createChainLoader, cqAutoStart, unpackRules,
               createRowFeed, splitBundle, replayBundle } = PURE;
