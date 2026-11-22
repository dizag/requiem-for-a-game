// src/adapters/net-relay/lockstep-step.js — one lockstep step: status(T)
// (ok / wait / stall / dead, the NACK of a missing code) and frame(T) (the
// codes of tick T, kept in hist for late NACKs). Installed on the lock
// object ls by createLock (lockstep.js).
import { D, HOLD_MS } from "./lockstep-consts.js";

/** status and frame on ls; now / send are the lock's clock and out path */
export function installStep(ls, now, send) {
  // 'ok' | 'wait:p' | 'stall:p' | 'dead:p'
  ls.status = function (T) {
    if (ls.dead) return "dead:" + ls.reason;
    const miss = [];
    for (let p = 0; p < ls.N; p++) {
      if (p === ls.me) continue;
      if (ls.outAt(p, T)) continue;          // мястото е свободно = 0
      if (!ls.boxes.has(T + "," + p)) miss.push(p);
    }
    if (miss.length === 0) {                    // input-ите дойдоха => НАТАТЪК
      ls.waitTick = -1; ls.paused = false; ls.held = false;
      return "ok";
    }
    // НОВ тик на изчакване = НОВА дупка → нулираме таймера, за да може
    // първият NACK да тръгне веднага (иначе плащаме и изчакването от
    // предишната пауза, която няма общо с тази).
    if (ls.waitTick !== T) { ls.waitTick = T; ls.waitSince = now(); ls.nackAt = 0; }
    const waited = now() - ls.waitSince;
    // противникът обяви пауза и я поддържа с keepalive → чакаме, не умираме
    let held = false;
    for (const p of miss) if (ls.peerPause[p] > now()) held = true;
    ls.held = held; ls.paused = true;
    if (!held) {
      if (waited > ls.deadMs) {
        ls.dead = true;
        ls.reason = "няма вход " + Math.round(waited / 100) / 10 + "s";
        return "dead:" + ls.reason;
      }
    } else if (waited > HOLD_MS) {
      ls.dead = true; ls.reason = "паузата отиде на 60s";
      return "dead:" + ls.reason;
    }
    // дупка = batch-ите, които покриваха T, са минали и няма да дойдат.
    // Тогава (или след паузата) поискаме кода — при жив канал се заздравява.
    let hole = false;
    for (const p of miss) if (ls.upTo[p] >= T + D) hole = true;
    if (!held && (hole || waited > ls.pauseMs) &&
        now() - ls.nackAt > 250) {
      ls.nackAt = now();
      send({ t: "N", tick: T, need: miss.map(p => [p, T]), src: ls.me });
    }
    return (waited > ls.pauseMs || hole ? "stall:" : "wait:") + miss.join(",");
  };

  ls.frame = function (T) {
    const f = new Array(ls.N).fill(0);
    // Поемател преди общото възкресение: мястото му още е дупка за
    // всички останали, а там кодът е 0 по правило (релето нулира и
    // препратеното, net-server.js zeroInHole). Собственият кадър следва
    // същото правило, иначе само поемателят прилага кода си.
    const rv = ls.reviveAt.get(ls.me);
    f[ls.me] = ((rv !== undefined && T < rv) || T >= ls.cutAt) ? 0 : (ls.own.get(T) || 0);
    ls.own.delete(T);
    for (let p = 0; p < ls.N; p++) {
      if (p === ls.me) continue;
      const k = T + "," + p;
      // За свободното място кодът Е 0 по правило, не по догадка.
      f[p] = ls.boxes.get(k) || 0;
      ls.boxes.delete(k);
    }
    ls.hist.set(T, f);                        // закъснелите NACK-и отговарят
    if (ls.hist.size > 128) ls.hist.delete(T - 128);
    return f;
  };
}
