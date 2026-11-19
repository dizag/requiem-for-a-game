// steps-room.cjs — the steps of the join/create chain (steps.cjs) on the
// room the code has now: a dead room closes, the room's rules, a taken
// code, MY MAZE's record moving to a new code, an ended code.
// Each step gets only the deps NEEDS names for it (JoinFlow builds them once):
//   deadRoom    roomSleep
//   roomRules   —
//   codeTaken   —
//   moveRecord  records, registry, roomSleep
//   ended       registry, clock
"use strict";
const { rulesMismatch } = require("./steps-envelope.cjs");

const liveIn = (r) => r.players.some((q) => q && q.readyState === 1);

const deadRoom = {
  name: "deadRoom", kind: "act",
  run(ctx, f) {
    if (ctx.isCreate && ctx.r && !liveIn(ctx.r)) {
      // 'create' по мъртъв код = НОВ свят, не настаняване в гробището:
      // без живи сокет-и там няма срещу кого да се играе, а старият seed
      // ражда „различни лабиринти“ между прозорците. Стаята се закрива
      // и се маркира като приключила — последвал join получава честен
      // отказ, а не тиха замръзнала карта.
      f.roomSleep.killRoom(ctx.r, "нов мазе по същия код");
      ctx.r = null;
    }
    return null;
  },
};

// Завладяването никога не сяда в чужда (жива) стая по същия код:
// иначе държи истинска седалка, която не праща вход, и чуждата игра
// засяда. Същото и за собствената жива стая — нова не се прави отгоре.
// нова страница в стара стая или обратното: отказ, никога разминаване
const roomRules = {
  name: "roomRules", kind: "check",
  run: (ctx) => (ctx.r && ctx.r.rules !== ctx.mRules ? rulesMismatch(ctx) : null),
};

const codeTaken = {
  name: "codeTaken", kind: "check",
  run(ctx) {
    if (ctx.conquest && ctx.r)
      return { refuse: "refused.codeTaken",
               log: "[stая " + ctx.code + "] conquest create по зает код — отказ" };
    return null;
  },
};

/* Siege Task 18: MY MAZE at another code than its record's (the
   record of a win at a code that was not MAZE-): the record moves
   with it when its old room is not played in. */
const moveRecord = {
  name: "moveRecord", kind: "act",
  run(ctx, f) {
    const { ws, code } = ctx;
    if (ctx.conquest && !ctx.r && ctx.mRules !== undefined) {
      const own = f.records.ownedBy(ws.cid);
      if (own && own.code !== code && !f.records.has(code)) {
        const old = f.registry.get(own.code);
        if (old && liveIn(old)) return { refuse: "refused.codeTaken" };
        if (old) f.roomSleep.dropRoom(old);
        f.records.dropRec(own);
        own.code = code;
        f.records.putRec(own);
      }
    }
    return null;
  },
};

const ended = {
  name: "ended", kind: "check",
  run(ctx, f) {
    const { code } = ctx;
    if (!ctx.r && !ctx.isCreate && !ctx.coldSq) {
      const en = f.registry.endedInfo(code);
      if (en) {
        // Линкът е за СВЪРШИЛА стая — честен отказ, не нов свят с нов
        // seed, който прилича на поемане на чуждия лабиринт.
        return { refuse: "refused.ended", c: true, args: { code: code },
                 log: "[stая " + code + "] join към приключила стая — отказ (" +
                      Math.round((f.clock.now() - en.at) / 1000) + " s след края)" };
      }
    }
    return null;
  },
};

const NEEDS = Object.freeze({
  deadRoom: ["roomSleep"], roomRules: [], codeTaken: [],
  moveRecord: ["records", "registry", "roomSleep"], ended: ["registry", "clock"],
});

module.exports = { NEEDS, deadRoom, roomRules, codeTaken, moveRecord, ended };
