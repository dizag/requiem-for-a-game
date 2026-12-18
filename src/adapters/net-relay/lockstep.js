// src/adapters/net-relay/lockstep.js — ESM port of net-lockstep.js (B0 T12).
// Same logic and constants as the UMD original, which stays the reference
// for the old page and the relay. Only the module wrapper changed.
// Lockstep-клиент v2.
// Модел (ГАТЕЛ 3/4): асинхронни sender-driven сесии, input-delay D=3 тика,
// строг lockstep — тик се-exec-ва САМО с всички входове.
// v2 (Фаза 2.4): сталът вече НЕ убива играта.
//   'wait:p'   < pauseMs (300 ms)  = нормален лаг, стъпката просто чака
//   'stall:p'  > pauseMs           = ОБЩА ПАУЗА, възстановима: поисканият
//                                    код идва по NACK и играта продължава
//   'lost:p'   > deadMs (10 s)     = загубен: помпата пита релето (comeBack),
//                                    не умира сама (seat states Task 3)
// Нищо НЕ се измисля: отговор на NACK идва само от собствения запис на
// източника (own или hist). Няма запис = кодът е 0 (няма натискане), също
// от hist/own, не от предположение.
// The parts (installed on the lock object, in the original order):
// lockstep-consts (D, HOLD_MS), lockstep-seats (free seats, V / cut / BACK),
// lockstep-step (status, frame), lockstep-stream (batches, NACK answers).
import { D } from "./lockstep-consts.js";
import { installSeats, installSeatMsgs } from "./lockstep-seats.js";
import { installStep } from "./lockstep-step.js";
import { installStream } from "./lockstep-stream.js";

export { D, HOLD_MS } from "./lockstep-consts.js";

// createLock({ me, N, send(msg), now?, pauseMs?, deadMs?, W? })
// send() е единственият изходен път; тестът забавя/къса там, браузърът не.
export function createLock(opts) {
  const now = opts.now || (() => Date.now());
  const send = opts.send;
  // B = redundancy опашка (в тикове). Всеки batch носи [T-B+1 .. T+D]:
  // освен D-те бъдещи тика той ПОВТАРЕ и B вече финални тика. Причина: с
  // само-бъдещ прозорец един загубен batch оставя празнина, която никой
  // следващ batch не покрива (прозорецът плъзва напред заедно с execTick).
  // Доказано в браузъра: 4-секундна дупка = доживотен пълзещ режим по 1
  // тик на 1.5 s. С опашка от 8 дупката се заздравява от следващия batch.
  // Назад са само ВЕЧЕ ФИНАЛНИ кодове, затова няма опасност от по-късна
  // корекция (напред би било нагаждане = мълчалив разсинхрон).
  const B = opts.B == null ? 8 : opts.B;
  const ls = {
    me: opts.me, N: opts.N, D: D, B: B,
    pauseMs: opts.pauseMs == null ? 300 : opts.pauseMs,
    deadMs: opts.deadMs == null ? 10000 : opts.deadMs,
    boxes: new Map(),                  // "tick,src" -> получен код
    upTo: new Array(opts.N).fill(-1),  // макс. тик, покрит от batch на противника
    own: new Map(),                    // tick -> MY commitнат код
    hist: new Map(),                   // tick -> frame (за отговор на NACK)
    sentThrough: -1,
    execTick: opts.startTick || 0,
    waitTick: -1, waitSince: 0, nackAt: 0,
    paused: false, held: false,
    peerPause: new Array(opts.N).fill(0),  // p -> краен срок на неговата пауза
    answered: new Map(),              // NACK key -> кога отговорих (анти-спам, НЕ отказ)
    hIn: new Map(),                    // tick -> вражески tickHash (5-та)
    desync: false,
    // UDP plan §3: the relay's proven frontier of my seat (-1: unknown,
    // today's batch) and its TOP_JUMP (lockstep-stream.js)
    ackTop: opts.ackTop || (() => -1),
    topJump: opts.topJump || 40,
  };

  // commit на MY вход за бъдещ tick; по-късен от прозореца = отхвърлен
  ls.commitOwn = function (tick, code) {
    if (tick < ls.execTick) return false;
    if (tick >= ls.cutAt) return false;    // net §6.7: cut — my seat is a hole
    const rv = ls.reviveAt.get(ls.me);   // дупка до възкресението = 0
    if (rv !== undefined && tick < rv) code = 0;
    ls.own.set(tick, code);
    if (tick <= ls.sentThrough)    // batch-ът, който го покриваше, е минал
      send({ t: "F", tick: tick, code: code, src: ls.me });
    return true;
  };
  // човешки натискане сега → влиза в сила след D тика (input delay)
  ls.press = function (code) { return ls.commitOwn(ls.execTick + D, code); };

  installSeats(ls);
  installStep(ls, now, send);
  installStream(ls, now, send);
  installSeatMsgs(ls);

  ls.advance = function () { ls.execTick++; };
  return ls;
}
