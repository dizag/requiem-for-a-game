// steps-entry.cjs — the first steps of the join/create chain (steps.cjs):
// the request's facts, the record's room, the via, ATTACK_COOL, the transit
// fee and what a create on an owned room or a square code really is.
// Each step gets only the deps NEEDS names for it (JoinFlow builds them once):
//   inRoom      —
//   entry       registry, homes, viaHows
//   revive      records, roomSleep, registry
//   via         portal
//   cool        records, notAttack, cooldowns
//   mate        records, notAttack, portal
//   fee         portal, records, wallets
//   ownedCreate records, roomSleep
//   squareEntry vacancy
"use strict";

const DONE = Object.freeze({ done: true });

// a socket already in a room: nothing (the turn still settles)
const inRoom = {
  name: "inRoom", kind: "check",
  run: (ctx) => (ctx.ws.room ? DONE : null),
};

const entry = {
  name: "entry", kind: "act",
  run(ctx, f) {
    const { ws, m } = ctx;
    // Лоби v1 (план A.2): 'create' е отделно съобщение — не се бърка с
    // join към съществуващ код. Никът идва от профила на клиента; без
    // ник стаята е анонимна КАКТО ПРЕДИ (test-net/test-resume го правят).
    ctx.isCreate = m.t === "create";
    // B0 T11: правилата на страницата (sessionHash hex). Липсващи = старата
    // страница. Дадени, но различни от релето = отказ още тук.
    ctx.mRules = (m.rules === undefined || m.rules === null) ? undefined : m.rules;
    ctx.nick0 = String(m.nick || "").trim().slice(0, 20);
    ctx.code = String(m.room || (ctx.isCreate && ctx.nick0
                       ? ctx.nick0.toUpperCase() + "МАЗЕ" : "DEFAULT"))
                 .slice(0, 16).toUpperCase();
    ctx.nk = ctx.nick0.toLowerCase();
    ctx.r = f.registry.get(ctx.code);
    /* World-map Task 7: the square this code is now (null for any other
       code, an old generation's or the legacy fnv1a one) and how the
       seat comes in — the value kept for it, never a later claim. */
    ctx.sqc = (f.homes.grid && /^MAZE-/.test(ctx.code)) ? f.homes.grid.byCode(ctx.code) : null;
    ws.how = (m.via && f.viaHows.has(m.via.how)) ? m.via.how : undefined;
    return null;
  },
};

/* Siege Task 18 (spec §7.2): a conquered maze always has its room —
   sleeping on its record if nothing else (a relay that dropped it).
   Its owner's MY MAZE (a conquest create on the code of its home
   record) opens it again when no seat plays there: the sleeping
   room is dropped and the owned maze is made below as before. Any
   other create on an owned code is an entry (an attack, or the
   owner into its live maze). Net §6.8 (Task 9 M2): a create on a
   sleeping maze is an entry too — it wakes it, never kills it. */
const revive = {
  name: "revive", kind: "act",
  run(ctx, f) {
    const rec = f.records.get(ctx.code);
    ctx.rec = rec;
    if (!ctx.r && rec && rec.rules) {
      const nr = f.roomSleep.buildOwnedRoom(rec);
      if (nr) { f.registry.set(ctx.code, nr); ctx.r = nr; f.registry.clearEnded(ctx.code); }
    }
    return null;
  },
};

/* World-map Task 8: the via is checked before anything else — the
   mode must fit the target (own / enter / transit / attack) and a
   portal entry (from + side) must come from the target's grid
   neighbour on that side. The seat keeps the mode (noteSeatCid);
   a portal entry is placed by the relay's portalIn (relayCmd). */
const via = {
  name: "via", kind: "act",
  run(ctx, f) {
    const { ws, m } = ctx;
    ws.viaJoin = true;
    delete ws.portal;
    if (m.via !== undefined && !m.watch) {
      const v = f.portal.viaCheck(m.via, ctx.sqc, ws.cid);
      if (!v.ok)
        return { refuse: "refused.via",
                 log: "[stая " + ctx.code + "] вход през портал: отказ (" + v.why + ")" };
      if (v.portal) ws.portal = v.portal;
    }
    return null;
  },
};

/* Siege Task 18 (spec §2.2): a seat entry into an owned maze while
   this identity's ATTACK_COOL runs is refused (watching is not) —
   before anything else touches the room */
const cool = {
  name: "cool", kind: "check",
  run(ctx, f) {
    const { ws, m, r } = ctx;
    if (r && !m.watch && f.records.ownedRec(r)) {
      // final review m3: the cool is keyed by CID — no id, no seat
      if (!ws.cid) return { refuse: "refused.noId" };
      // world-map Task 8: ATTACK_COOL gates an attack only
      const left = f.notAttack.has(ws.how) ? 0 : f.cooldowns.coolLeft(r, ws.cid);
      if (left > 0)
        return { refuse: "refused.cool", args: { ms: left },
                 log: "[stая " + ctx.code + "] вход в ATTACK_COOL — отказ (" +
                      Math.ceil(left / 1000) + " s)" };
    }
    return null;
  },
};

/* clans part 2 (owner 2026-12-10): a seat entry into an owned maze that
   is an attack is refused when the owner is a clanmate of a full clan
   (a transit, the owner's own entry and watching are not attacks) */
const mate = {
  name: "mate", kind: "check",
  run(ctx, f) {
    const { ws, m, r } = ctx;
    const rec = r && !m.watch ? f.records.ownedRec(r) : null;
    if (rec && !f.notAttack.has(ws.how) && f.portal.mates(rec.cid, ws.cid))
      return { refuse: "refused.clanmate", log: "[stая " + ctx.code + "] нападение на съкланов лабиринт — отказ" };
    return null;
  },
};

/* World-map Task 9 (R12): a transit pays its fee to the maze's owner
   here, in the same turn as the seat below (settleTransit refunds it
   when no seat came of it). The entrant confirms the fee it saw
   (via.fee); a fee that changed since is refused. Clans part 2: a
   clanmate of the owner pays nothing (fee 0, no ws.paid). */
const fee = {
  name: "fee", kind: "act",
  run(ctx, f) {
    const { ws, m, sqc, code } = ctx;
    delete ws.paid;
    if (ws.portal && ws.how === "transit" && !m.watch) {
      const fee = f.portal.transitFee(sqc, ws.cid), to = f.records.recAt(sqc).cid;
      if (m.via.fee === fee && fee === 0) return null;
      const key = (m.via.fee !== fee) ? "refused.fee" : f.wallets.pay(ws.cid, to, fee, code);
      if (key) return { refuse: key, log: "[stая " + code + "] транзит: отказ (" + key + ")" };
      ws.paid = { fee: fee, to: to, code: code };
      console.log("[stая " + code + "] транзит: платени " + fee + " т. на собственика");
    }
    return null;
  },
};

const ownedCreate = {
  name: "ownedCreate", kind: "act",
  run(ctx, f) {
    const { ws, m, r, code } = ctx;
    if (r && ctx.isCreate && f.records.ownedRec(r)) {
      const mine = m.conquest === true && !!ws.cid && ws.cid === r.owner &&
                   !!f.records.ownedBy(ws.cid) && f.records.ownedBy(ws.cid).code === code;
      if (mine && (r.sleeping || !r.players.some((q) => q && q.readyState === 1))) {
        f.roomSleep.dropRoom(r);
        ctx.r = null;
      } else if (r.sieged) ctx.isCreate = false;
      // (the live 1-seat maze of the win: its owner's repeat create is
      // refused.codeTaken below, as before)
    } else if (r && ctx.isCreate && (r.sleeping || f.roomSleep.napNow(r))) ctx.isCreate = false;
    return null;
  },
};

/* World-map Task 7: on a square code a create is an entry when the
   square is another's, or its open room is played in now (never a
   new world over the seats inside, never refused.codeTaken). */
const squareEntry = {
  name: "squareEntry", kind: "check",
  run(ctx, f) {
    const { ws, r, sqc, rec } = ctx;
    if (ctx.isCreate && sqc && !rec &&
        (sqc.owner !== ws.cid || (r && r.open && f.vacancy.roomLive(r)))) ctx.isCreate = false;
    // a join on a square code with no room and no record builds it (cold)
    ctx.coldSq = !!(sqc && !r && !rec && !ctx.isCreate && ctx.mRules !== undefined);
    return null;
  },
};

const NEEDS = Object.freeze({
  inRoom: [], entry: ["registry", "homes", "viaHows"], revive: ["records", "roomSleep", "registry"],
  via: ["portal"], cool: ["records", "notAttack", "cooldowns"], mate: ["records", "notAttack", "portal"],
  fee: ["portal", "records", "wallets"],
  ownedCreate: ["records", "roomSleep"], squareEntry: ["vacancy"],
});

module.exports = { NEEDS, DONE, inRoom, entry, revive, via, cool, mate, fee, ownedCreate, squareEntry };
