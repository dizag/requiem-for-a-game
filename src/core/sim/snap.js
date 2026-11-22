// src/core/sim/snap.js — the world's sensors and state transfer:
// snapshot, tickHash, layerChecksums, layerSums, wireHash, mazeId and
// serialize / restore (the header + the layers + the RNG position).
"use strict";
import { fnv1a } from "../hash.js";
import { SNAP_V } from "../units.js";

// c: {w, HK, LS, rng, COLS, ROWS} -> {snapshot, tickHash, layerChecksums,
// layerSums, wireHash, serialize, restore, mazeId}
function installSnap(c){
  const { w, HK, LS, rng, COLS, ROWS } = c;
  function cqSnap(){
    if (!w.cq) return "";
    // маската на взетите кули идва от добавката (legacyHash); без добавки = 0
    const m = HK.legacyHash.length ? HK.legacyHash.map(f => f(w)).join(":") : 0;
    return "|Q" + m + "," + w.cq.attempt + "," + w.cq.coolUntil + "," + w.cq.t0 +
           (w.conquered ? "C" : "");
  }

  /* ---------- хук за тестове/мрежа: snapshot и hash --------------------*/
  function snapshot(){
    let s = w.state.charCodeAt(0) + "," + w.tick + "," + w.dots.size +
            "," + w.spawnQueue.length + "," + w.ghosts.length +
            "," + w.energ.size;
    for (const h of w.heroes){
      s += "|H" + h.x + "," + h.y + "," + h.h + "," + h.want + "," +
           (h.moving ? 1 : 0) + "," + (h.alive ? 1 : 0) + "," +
           (h.done ? 1 : 0) + "," + h.score + "," + (h.pow > 0 ? 1 : 0) +
           "," + h.hp;
    }
    for (const g of w.ghosts){
      s += "|G" + g.x + "," + g.y + "," + g.h + "," + (g.moving ? 1 : 0) +
           "," + g.rest + "," + (g.eaten ? 1 : 0);
    }
    return s + cqSnap();
  }
  function tickHash(){
    // rolling hash = snapshot + dots ключовете в insertion order (детермин.)
    let s = snapshot();
    for (const k of w.dots) s += "," + k;
    return fnv1a(s);
  }
  // Етап 2 (DESIGN-layers-v2): същият материал, но разсятен по слоеве —
  // за АТРИБУЦИЯ на дивергенция и за manifest-а на веригата. НЕ е нов
  // wire-хеш: tickHash си остава единният truth (няма втори източник).
  // Conquest-суфиксът (|Q…, последен в snapshot-а) се отрязва ПРЕДИ
  // разсяката и влиза в слоя dots (състоянието на картата: точки, кули) —
  // иначе пада в отрязаните H/G-сегменти. В classic суфиксът е "" =>
  // checksum-ите са бит-идентични с преди. net-layers.js project() = същото.
  function layerChecksums(){
    const s = snapshot(), q = cqSnap();
    const sp = s.slice(0, s.length - q.length).split(/(?=\|[HG])/);
    const dots = [...w.dots].join(",");
    return {
      live: fnv1a((sp[1] || "") + (sp[2] || "")),
      dots: fnv1a((sp[0] || "") + q + (dots ? "," + dots : "")),
    };
  }
  /* ---------- serialize/restore — state transfer за late-join (v2) ----
     v2 (B0 T3): заглавие (seed, RNG-позиция, tick, state, msg, simMs,
     loopErr) + layers: {id: json} от регистъра на пластовете. Носи ВСИЧКО,
     от което продължението на симулацията зависи: Set-овете с РЕДА на
     вмъкване (tickHash зависи от него), таймерите/трупачите на движителите
     и RNG-позицията (seed + брой тегления). terrain е STATIC — пътува само
     сумата му (друг лабиринт = отказ). Снап без seed не е възстановим:
     restore хвърля, не гадае (невалиден вход = отказ). v1 не се чете. */
  function serialize(){
    return JSON.stringify({
      v: SNAP_V,
      seed: rng.seed, rn: rng.count(), tick: w.tick, state: w.state, msg: w.msg, msgArgs: w.msgArgs,
      simMs: w.simMs, loopErr: w.loopErr,
      layers: LS.serialize(w)
    });
  }
  function restore(str){
    const d = (typeof str === "string") ? JSON.parse(str) : str;
    if (!d || d.seed === null || d.seed === undefined)
      throw new Error("restore: snapshot без seed — възстановяването е невъзможно");
    // artifacts T10: стар формат се вдига от плъгините (кука upgradeSnap) преди проверката
    const up = HK.upgradeSnap.reduce((acc, f) => f(acc, w), d);
    restoreUp(up);
  }
  function restoreUp(d){
    if (d.v !== SNAP_V) throw new Error("restore: непознат формат на снапа v=" + JSON.stringify(d.v));
    // LS.restore проверява всички пластове ПРЕДИ да пипне w (отказ, не гадаене)
    LS.restore(w, d.layers);
    w.tick = d.tick; w.state = d.state; w.msg = d.msg; w.msgArgs = d.msgArgs ?? null;
    w.simMs = d.simMs; w.loopErr = d.loopErr;
    // RNG-пазач: СЪЩИЯТ seed, зареден до СЪЩИЯ брой тегления. Нов свят с
    // един и същи opts е консумирал същия prefix при генерирането, но тук
    // веригата се подновява изцяло — позицията е абсолютна (rndN от снапа).
    rng.resume(d.seed, d.rn);
  }
  // per-layer checksums {terrain, pickups, actors, effects, ownership}
  // (B0, new); tickHash/layerChecksums above stay the legacy sensors
  function layerSums(){ return LS.sums(w); }
  // net §6.3: the hash peers compare (H, catch-up, the relay's snapshot
  // check). No plugin layers (classic) = tickHash bit for bit; otherwise
  // tickHash + the plugin layers' checksums (LS.wireIds: sorted by id, the
  // value layerSums() gives), so a plugin-layer desync is seen on the wire.
  function wireHash(){
    const h = tickHash();
    if (!LS.wireIds.length) return h;
    return fnv1a(String(h) + "|" +
                 LS.wireIds.map(id => id + ":" + (LS.byId[id].checksum(w) >>> 0)).join(","));
  }
  // Сензор за карта (Етап 2): ЕДНА реализация в к-а — релей, страница и
  // харнеси смятат един и същи стринг; сравним МЕЖДУ имплементациите.
  // Покрита dims + стеновите бити — произходът (генератор/файл) е
  // безразличен: еднакъв стринг = еднакъв лабиринт.
  function mazeId(){
    return COLS + "x" + ROWS + ":" + fnv1a(w.maze.join(""));
  }
  return { snapshot, tickHash, layerChecksums, layerSums, wireHash, serialize, restore, mazeId };
}

export { installSnap };
