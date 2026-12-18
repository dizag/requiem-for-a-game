// src/adapters/net-relay/lockstep-stream.js — the lock's input stream: the
// preload / resume start, my final codes (fin, finalCode), the batch after
// each step and the I / F / N / p / H messages of the others. Installed on
// the lock object ls by createLock (lockstep.js).
import { D } from "./lockstep-consts.js";

/** preload, resumeAt, batchAfterStep and onMsg on ls */
export function installStream(ls, now, send) {
  const B = ls.B;
  // "броене" преди старт: первите D входа + batch [0..D-1]
  ls.preload = function (from) {
    const s = from || 0;
    const codes = [];
    for (let t = s; t < s + D; t++) codes.push(ls.own.get(t) || 0);
    send({ t: "I", tick: s, codes: codes, src: ls.me });
    ls.sentThrough = s + D - 1;
  };
  /* P2 resume: влизане ОТ СРЕДАТА на потока (страницата вика след
     restore+replay до C). Нулите в own са ЗАПИСАНИ „нищо не е натиснато",
     не са fabrication: при resume играчът наистина още не натиска, а
     записаната нула се отговаря по NACK (finalCode) — другите не умират,
     чакайки го. Първият batch тръга веднага, за да не чака edge-а. */
  ls.resumeAt = function (J) {
    ls.execTick = J;
    for (let t = J; t < J + D; t++) ls.own.set(t, 0);
    ls.preload(J);
  };
  // Моят ФИНАЛЕН код за tick. Натискането се комитва на execTick+D, значи
  // веднаж след стъпка X кодовете за X+1..X+D са РЕШЕНИ (по-късно
  // натискане засяга само X+1+D). Записваме ги изрично, включително нулите:
  // незаписаният код „няма натискане" не може да се върне по NACK, а това
  // е масовият случай — двамата играча, които нищо не натискат, стояха
  // заключени до 10 s (доказано в два истински браузъра).
  const fin = new Map();
  function finalCode(t) {
    if (fin.has(t)) return { ok: true, code: fin.get(t) };
    if (ls.own.has(t)) return { ok: true, code: ls.own.get(t) };
    const f = ls.hist.get(t);
    if (f) return { ok: true, code: f[ls.me] };
    return { ok: false };
  }
  // стъпих T → batch [T-B+1 .. T+D]: опашка от финални + D бъдещи.
  // умишлено режем непознатото начало, за да е codes[i] == tick start+i.
  ls.batchAfterStep = function (T) {
    // Този миг е точният: кодовете за T+1..T+D току-що станаха окончателни.
    for (let t = T + 1; t <= T + D; t++) fin.set(t, ls.own.get(t) || 0);
    if (fin.size > 2000) {
      for (const k of fin.keys()) { if (k < T - 64) fin.delete(k); else break; }
    }
    let start = T - B + 1;
    // UDP plan §3: the relay's proven frontier k of my seat (-1: none, the
    // socket's in-order path — the tail of B is enough there). The tail
    // reaches back to k+1, so a run of lost datagrams leaves no hole in
    // the relay's archive; when its top may be more than TOP_JUMP behind
    // my batch, the range k+1 .. k+TOP_JUMP goes first (the relay moves
    // its top by at most TOP_JUMP per frame).
    const k = ls.ackTop();
    if (k >= 0 && k + 1 < start) {
      if (T + D > k + ls.topJump) sendRange(k + 1, k + ls.topJump);
      start = Math.max(k + 1, T + D - ls.topJump + 1);
    }
    while (start <= T && !finalCode(start).ok) start++;
    const codes = [];
    for (let t = start; t <= T + D; t++) {
      codes.push(t <= T ? finalCode(t).code : (ls.own.get(t) || 0));
    }
    send({ t: "I", tick: start, codes: codes, src: ls.me });
    ls.sentThrough = T + D;
  };

  // my codes from..to as one I (only codes I really have; false: none)
  function sendRange(from, to) {
    const codes = [];
    for (let t = from; t <= to; t++) {
      const c = finalCode(t);
      if (c.ok) codes.push(c.code);
      else if (t >= ls.execTick) codes.push(ls.own.get(t) || 0);
      else break;
    }
    if (codes.length === 0) return false;
    send({ t: "I", tick: from, codes: codes, src: ls.me });
    return true;
  }
  /* UDP plan §4 (relay-link.js): the channel died; my codes from..
     sentThrough again, in order, in steps of at most `step` (the relay's
     TOP_JUMP), on the socket. true: all of them went (from on was mine to
     send); false: a code in the range is no longer here. */
  ls.resendFrom = function (from, step) {
    if (from > ls.sentThrough) return true;
    if (!finalCode(from).ok && from < ls.execTick) return false;
    for (let a = from; a <= ls.sentThrough; a += step) {
      const b = Math.min(a + step - 1, ls.sentThrough);
      for (let t = a; t <= b; t++)
        if (!finalCode(t).ok && t < ls.execTick) return false;
      if (!sendRange(a, b)) return false;
    }
    return true;
  };

  ls.onMsg = function (m) {
    if (m.src === ls.me) return;
    if (m.t === "I") {
      // batch-ът носи и ОПАШКА от минали тикове — те вече са exec-нати,
      // затова се пропускат (това е преизпълнение, не липса).
      let end = m.tick - 1;
      for (let i = 0; i < m.codes.length; i++) {
        const t = m.tick + i;
        if (t < ls.execTick) continue;
        ls.boxes.set(t + "," + m.src, m.codes[i]);
        end = t;
      }
      if (end > ls.upTo[m.src]) ls.upTo[m.src] = end;
    } else if (m.t === "F") {
      if (m.tick >= ls.execTick) ls.boxes.set(m.tick + "," + m.src, m.code);
    } else if (m.t === "N") {
      // противникът иска мои кодове → отговор с РАНЖ [tick..tick+D], не по
      // един тик, и само от финални code-ове (няма измисляне на 0).
      for (const [p, tick] of (m.need || [])) {
        if (p !== ls.me) continue;
        const key = tick + "," + m.src;
        // Анти-спам, НЕ доживотен отказ: ако отговорът е загубен в същата
        // дупка, следващият NACK трябва отново да получи отговор. Иначе
        // двамата се заключват и умират на 10 s (доказано в браузъра).
        // 200 ms е под интервала на запитване (250 ms), та при жив канал
        // нито един NACK да не бъде отбит.
        const lastAns = ls.answered.get(key);
        if (lastAns !== undefined && now() - lastAns < 200) continue;
        const codes = [];
        for (let t = tick; t <= tick + D; t++) {
          const c = finalCode(t);
          if (!c.ok) break;
          codes.push(c.code);
        }
        if (codes.length === 0) continue;     // нямам ги → не измислям
        ls.answered.set(key, now());
        if (ls.answered.size > 2000) ls.answered.clear();
        send({ t: "I", tick: tick, codes: codes, src: ls.me });
      }
    } else if (m.t === "p") {
      // пауза-сигнал: държи общата пауза жива, докато се подновява
      ls.peerPause[m.src] = m.on ? now() + 4000 : 0;
    } else if (m.t === "H") {
      ls.hIn.set(m.tick + "," + m.src, m.h);   // проверката е отстрани
    }
  };
}
