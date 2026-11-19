// steps-envelope.cjs — the checks of the join/create chain (steps.cjs) on
// who may come in and what the request carries: the private room, proto,
// the rules and their plugin set, the map, worldOpts, the conquest's id and
// the MAZE- code. All are checks: none changes a collaborator or a room.
// Each step gets only the deps NEEDS names for it (JoinFlow builds them once):
//   private     portal
//   proto       proto
//   rules       stdIds, pluginsOf, rulesHexOf
//   map         roomMaps, maps
//   worldOpts   worldOptsMax, createWorld, roomMaps
//   conquestId  —
//   mazeCode    records
"use strict";

/* Net §6.8 (Task 7 fix I1): worldOpts must be plain JSON data — a plain
   object at the top, then only plain objects, arrays, strings, finite
   numbers, booleans and null, and no own key "__proto__", "constructor" or
   "prototype" at any depth. Shape only: the relay stays blind to what the
   options mean. Such keys would make a merge depend on its style. */
const BAD_OPT_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function isPlainOpts(v) {
  const plainObj = (o) => o !== null && typeof o === "object" && !Array.isArray(o) &&
    Object.getPrototypeOf(o) === Object.prototype;
  const walk = (x, depth) => {
    if (depth > 32) return false;
    if (x === null || typeof x === "string" || typeof x === "boolean") return true;
    if (typeof x === "number") return Number.isFinite(x);
    if (Array.isArray(x)) return x.every((e) => walk(e, depth + 1));
    if (!plainObj(x)) return false;
    for (const k of Object.keys(x)) {
      if (BAD_OPT_KEYS.has(k)) return false;
      if (!walk(x[k], depth + 1)) return false;
    }
    return Object.getOwnPropertyNames(x).every((k) => !BAD_OPT_KEYS.has(k));
  };
  return plainObj(v) && walk(v, 0);
}

// the page's rules differ from the relay's (or the room's)
const rulesMismatch = (ctx) => ({
  refuse: "refused.rules", c: true,
  log: "[stая " + ctx.code + "] " + ctx.m.t + " с други правила — отказ",
});

// Фаза A (спец §3.5): стаята на завладяването е частна. Чужд CID —
// join, watch или create по кода — получава отказ, преди всичко
// друго (и преди „create по мъртъв код“, който иначе би я закрил
// докато създателят е в resume-прозореца).
const privateRoom = {
  name: "private", kind: "check",
  run(ctx, f) {
    if (ctx.r && f.portal.foreign(ctx.r, ctx.ws))
      return { refuse: "refused.private",
               log: "[stая " + ctx.code + "] чужд " + ctx.m.t + " към частна стая — отказ" };
    return null;
  },
};

// Net §6.9 (controller ruling on a missing proto): a room with a
// plugin set needs proto; without one only the classic wire passes
const proto = {
  name: "proto", kind: "check",
  run(ctx, f) {
    const { m, r, code } = ctx;
    ctx.envelope = m.plugins !== undefined || m.worldOpts !== undefined;
    if (m.proto !== undefined && m.proto !== f.proto)
      return { refuse: "refused.proto", c: true,
               log: "[stая " + code + "] " + m.t + " с друг proto — отказ" };
    if (m.proto === undefined && (ctx.mRules !== undefined || ctx.envelope || (r && (r.rules || r.proto))))
      return { refuse: "refused.proto", c: true,
               log: "[stая " + code + "] " + m.t + " без proto към стая с правила — отказ" };
    return null;
  },
};

// Net §6.0: the set of a room this message makes (a create, or a
// join to a code with no room): ids from the registry (unknown =
// refused.rules), and the page's rules must be that set's hash. A
// join to a live room only compares rules with the room's (roomRules).
const rules = {
  name: "rules", kind: "check",
  run(ctx, f) {
    const { m } = ctx;
    if (ctx.envelope && ctx.mRules === undefined) return rulesMismatch(ctx);
    ctx.mSet = null;
    if (ctx.mRules !== undefined && (ctx.isCreate || !ctx.r)) {
      const ids = m.plugins === undefined ? f.stdIds : m.plugins;
      let mSet;
      try {
        mSet = f.pluginsOf(ids);
        if (f.rulesHexOf(mSet) !== ctx.mRules) mSet = null;
      } catch (e) { mSet = null; }
      if (!mSet) return rulesMismatch(ctx);
      ctx.mSet = mSet;
    }
    return null;
  },
};

// review M9: the declared map first — a map the relay has no file
// for is refused by name (refused.noMap), not as a bad worldOpts
// (the world check below would fail for the missing layout)
const map = {
  name: "map", kind: "check",
  run(ctx, f) {
    const { m } = ctx;
    ctx.mMap = String(ctx.coldSq ? ctx.sqc.form : (m.map || "")).toLowerCase();
    if (ctx.mSet && f.roomMaps.rulesMapOf(ctx.mMap) === null)
      return { refuse: "refused.noMap", c: true, args: { map: ctx.mMap || f.maps.MAPS.default },
               log: "[stая " + ctx.code + "] " + m.t + " с непозната карта " +
                    JSON.stringify(ctx.mMap) + " — отказ" };
    return null;
  },
};

// Net §6.8: worldOpts — a plain object, at most worldOptsMax bytes
// of JSON, and one createWorld accepts with this set (the core is
// the only judge of what is inside)
const worldOpts = {
  name: "worldOpts", kind: "check",
  run(ctx, f) {
    const { m } = ctx;
    if (ctx.mSet && m.worldOpts !== undefined) {
      const wo = m.worldOpts;
      let ok = isPlainOpts(wo);
      try {
        ok = ok && Buffer.byteLength(JSON.stringify(wo), "utf8") <= f.worldOptsMax;
        if (ok) f.createWorld({ ...wo, ...f.roomMaps.geoOf(ctx.mMap),
                                plugins: ctx.mSet, seed: 1, nHeroes: 1 });
      } catch (e) { ok = false; }
      if (!ok)
        return { refuse: "refused.worldOpts", c: true,
                 log: "[stая " + ctx.code + "] " + m.t + " с невалиден worldOpts — отказ" };
    }
    return null;
  },
};

const conquestId = {
  name: "conquestId", kind: "check",
  run(ctx) {
    ctx.conquest = ctx.isCreate && ctx.m.conquest === true;
    if (ctx.conquest && !ctx.ws.cid) return { refuse: "refused.noId" };
    return null;
  },
};

// MAZE-код: само собственият CID и само за MY MAZE (няма заемане на
// освободен чужд код, няма и класическа стая с частно име)
const mazeCode = {
  name: "mazeCode", kind: "check",
  run(ctx, f) {
    const { ws, r, code } = ctx;
    if (/^MAZE-/.test(code) && !(r && f.records.ownedRec(r) && r.sieged) &&
        !(ctx.conquest && f.records.starterOk(ws.cid, code)) &&
        !(ctx.sqc && ctx.mRules !== undefined))   // world-map Task 7: squares are open
      return { refuse: "refused.private",
               log: "[stая " + code + "] " + ctx.m.t + " по чужд MAZE-код — отказ" };
    return null;
  },
};

const NEEDS = Object.freeze({
  private: ["portal"], proto: ["proto"], rules: ["stdIds", "pluginsOf", "rulesHexOf"],
  map: ["roomMaps", "maps"], worldOpts: ["worldOptsMax", "createWorld", "roomMaps"],
  conquestId: [], mazeCode: ["records"],
});

module.exports = { NEEDS, isPlainOpts, rulesMismatch, private: privateRoom, proto, rules, map, worldOpts,
                   conquestId, mazeCode };
