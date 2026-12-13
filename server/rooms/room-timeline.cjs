// room-timeline.cjs — RoomTimeline: the scene's time line of a room's seats
// (the holes r.vac, the X frontier r.top), the room log, the common pause and
// the measured revival tick. No state of its own: everything lives on the
// room `r`; the numbers come in through the constructor (PAC_LOG, PAC_STALE_MS,
// PAC_MARGIN are read where they were read before).
"use strict";

class RoomTimeline {
  constructor({ logMax, staleMs, tickMs, margin }) {
    this.logMax = logMax;
    this.staleMs = staleMs;
    this.tickMs = tickMs;
    this.margin = margin;
  }

  /* Общият тик на възкресение, измерен. `skip` = таблицето, което поема
     седалката: то е ОТЗАД (току-що наваксва), не е мярка за светa.
     Долният ред дава ГОРНА граница на това къде може да е живото табло в
     МИГА, в който обявяването ще кацне у него: точната позиция от кадъра
     + времето, което кадърът е пътувал натам, + времето до таблото, + 1. */
  revivalTick(r, now, skip) {
    let est = r.maxT, unknown = 0;
    for (const p of r.players) {
      if (p === null || p === skip || p.readyState !== 1) continue;
      if (p.pos === undefined || now - p.posAt > this.staleMs) { unknown++; continue; }
      const e = p.pos + (now - p.posAt) / this.tickMs;   // максимална възможна скорост
      if (e > est) est = e;
    }
    const measured = Math.ceil(est) + this.margin;  // резервът Е двата пътя + 1
    const guess = r.maxT + 25;     // старото число: остава като долна граница
    return { at: Math.max(measured, guess), measured: measured,
             guess: guess, unknown: unknown };
  }

  pushLog(r, e) {
    r.log.push(e);
    if (r.log.length > this.logMax) r.log.splice(0, 100);
  }

  /* Поддържана обща пауза: LS на чакащите държи "held" до 60 s, стига
     keepalive-ът да идва. Без него изчакването се яде от 10-секундния
     drop-бюджет (репро B: двамата чакат и умират на 10.5 s). */
  pauseSend(r, seat, on) {
    const msg = JSON.stringify({ t: "p", on: on ? 1 : 0, src: seat });
    for (const p of r.players) if (p !== null && p.readyState === 1) p.send(msg);
    for (const wt of (r.watch || [])) if (wt.readyState === 1) wt.send(msg);
  }

  /* ВРЕМЕВА ЛИНИЯ НА СЦЕНАТА. r.vac: седалка -> списък [от, до] интервали,
     в които мястото е било дупка (героят не стъпва на сцената); до = null
     значи дупката е все още отворена.
     Защо не се вади от архива: архивът помни КАКВИ кодове са минали, но не и
     ДАЛИ героят е бил на сцената, когато са минали. Единичното „from =
     последен запис + 1“ описва само ПОСЛЕДНАТА вакантност, а при повторно
     поет стол мястото е било дупка и ОТ нулата. Доказано от
     старата проба probe-scope.js: 178 от 420 общи тика с различен модел
     жив/мъртъв, първият от тик 0, при едни и същи входове. Затова списъкът
     се трума там, където вакантността реално се променя, и се предава
     целия (net-catchup.js го чете). */
  // net §6.7: a span is [from, to, kindOut, kindIn, mid]: the kinds of its
  // two ends (default out/in) and mid = [[tick, kind]] inside the hole
  spanOpen(r, seat, at, kind) {
    r.vac = r.vac || new Map();
    let list = r.vac.get(seat);
    if (!list) r.vac.set(seat, (list = []));
    if (list.length && list[list.length - 1][1] === null)
      return false;                     // дупката вече е отворена — не се удвоява
    list.push(kind && kind !== "out" ? [at, null, kind] : [at, null]);
    return true;
  }

  /* B0 T11: X-фронтът на седалка (r.top). -1 преди всичко. seedTop само го
     вдига — при предаване на седалка новият държач не може да праща X за
     тикове, които живите табла вече са стъпили. */
  /* Net §6.7 (ruling): the LAG_CUT clock, cut and AWAY belong to a room made
     with proto >= 1 (rules or not). A legacy room (no proto) keeps the
     RESUME_MS pause: its clients do not know {t:"cut"}. */
  cutOn(r) { return (r.proto | 0) >= 1; }
  topOf(r, seat) {
    r.top = r.top || new Map();
    return r.top.has(seat) ? r.top.get(seat) : -1;
  }
  seedTop(r, seat, t) {
    if (!(r.cmds || this.cutOn(r)) || !Number.isInteger(t)) return;
    if (t > this.topOf(r, seat)) r.top.set(seat, t);
  }

  spanClose(r, seat, at, kind) {
    const list = r.vac && r.vac.get(seat);
    if (!list || !list.length) return false;
    const last = list[list.length - 1];
    if (last[1] !== null) return false; // няма открита дупка за затваряне
    last[1] = at;
    if (kind && kind !== "in") { last[2] = last[2] || "out"; last[3] = kind; }
    return true;
  }
  // net §6.7: BACK after away is "back"; after out (or an away that became
  // out at AWAY_MS) it is "in"
  backKind(r, seat) {
    const list = r.vac && r.vac.get(seat);
    const sp = list && list.length ? list[list.length - 1] : null;
    return sp && sp[1] === null && sp[2] === "away" && !(sp[4] && sp[4].length) ? "back" : "in";
  }
  /* Net §6.7: the code in ANY hole — closed [от, до) or still open [от, ...)
     — is 0 for everyone (a cut seat's socket may still send late codes).
     Правило 0 в ЗАТВОРЕНА дупка [от, до): там кодът на мястото Е 0 за ВСИЧКИ.
     Поемателят (нов или върнат) започва от C < до и праща свои кодове за
     тиковете преди общото възкресение. Таблата не чакат дупката (outAt) и
     прилагат кода само ако е кацнал ПРЕДИ тяхната стъпка — едно табло вижда
     кода, друго вижда 0 (старата проба probe-reseat.js, ~1 от 4: тик 326
     P0=0,0,2,0 ≠ P1=0,0,0,0). Героят е мъртъв, светът не се разцепва, но
     кадърът е различен. Релето е единственият път на входа и на архива, затова
     нулира тук: живите и опашката на бандъла получават една и съща нула. */
  zeroInHole(r, seat, m) {
    const list = r.vac && r.vac.get(seat);
    if (!list || !list.length) return;
    const inHole = (t) => {
      for (const sp of list)
        if (t >= sp[0] && (sp[1] === null || t < sp[1])) return true;
      return false;
    };
    if (m.t === "I" && Array.isArray(m.codes)) {
      for (let i = 0; i < m.codes.length; i++)
        if (m.codes[i] && inHole(m.tick + i)) m.codes[i] = 0;
    } else if (m.t === "F" && m.code && inHole(m.tick)) m.code = 0;
  }
}

module.exports = { RoomTimeline };
