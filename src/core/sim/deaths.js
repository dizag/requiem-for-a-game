// src/core/sim/deaths.js — the touches of a substep (killCheck) and the
// one death path (w.killHeroes), the life-point hit (w.hurtHero) and the
// goals' answer to a death (resolveEnd).
"use strict";
import { shieldOn } from "../machine/util.js";

// c: {w, MACH, HK, NUM, KILL2}, keys: installKeys's -> {killCheck}; sets
// w.killHeroes, w.hurtHero
function installDeaths(c, keys){
  const { w, MACH, HK, NUM, KILL2 } = c;
  const { heroTouch, ghostTouch } = keys;
  // cool: a ghost death asked for it (row startCool). Hero-vs-hero deaths
  // (killHero "b") ask for no cool: in conquest they fail the attempt via w.cq.
  // state machine Task 11: the goals layer's world.death, subject {cool}:
  // attemptLost (conquest: the world waits coolTicks and resets), exitWon /
  // allCaught (classic); owned has no row: the dead stay dead, no end.
  function resolveEnd(cool){
    MACH.value("goals", "world", "death", w, { cool });
  }

  function killCheck(){
    // убийството е непрекъснато: проверка всеки substep, отрязват се
    // ВСИЧКИ попадения от позициите ПРЕДИ триенето (консистентно при N).
    // С активен енерджър обратното: духът се „рестартира" (телепорт далеч,
    // както в оригинала), а безправният играч умира от правия.
    const victims = [];   // {h, by} — by е маркер за екрана (deadTo), не
    // симулационно състояние: пишува се ЕДНЪЖ при смъртта от
    // детерминистично събитие, затова липсва в snapshot/tickHash.
    // Ако физиката някога го прочете — задължително влиза в хаша.
    const repelled = [];
    // герой×дух = ред от слоя interaction (event "collide");
    // редовете само трупат в out, прилага се след прохода (ред както преди)
    const out = { victims, repelled, cool: false, block: false };
    // B0 T9: rel classic = "none"; conquest/owned = собственикът ли е героят
    // (ghostTouch). Редът block тук само вдига out.block, който killCheck
    // не чете: стената е в heroWall/ghostWall.
    for (const h of w.heroes){
      for (const g of w.ghosts){
        const dx = g.x - h.x, dy = g.y - h.y;
        if (dx * dx + dy * dy >= KILL2) continue;
        ghostTouch(h, g, out);
        if (!g.eaten) break;              // „очите" не спират търсенето
      }
    }
    // играч хваща играч = ред от слоя interaction (collide hero hero, siege Task 14):
    // всяка наредена двойка живи герои под KILL2, по ред на мястото (a, после
    // b). killHero "b" трупа жертвата; block тук не прави нищо
    // (блокирането е в heroWall). Със днешните редове: безправният умира от
    // правия, еднакво състояние = без убийство (Adit, ное 2026); жертва на
    // двама прави носи „by" на по-малкото място, както преди.
    for (let a = 0; a < w.heroes.length; a++){
      const ha = w.heroes[a];
      if (!ha.alive) continue;
      for (let b = 0; b < w.heroes.length; b++){
        const hb = w.heroes[b];
        if (b === a || !hb.alive) continue;
        const dx = ha.x - hb.x, dy = ha.y - hb.y;
        if (dx * dx + dy * dy >= KILL2) continue;
        heroTouch(ha, hb, out);
      }
    }
    // Изяден дух = „очи": телепорт в гнездото/далеч + RESPAWN_MS почивка,
    // след която revive като обикновен. Не е премахнат от масива — кастинг
    // си остава неговият, а maxGhosts не се преизпълва.
    // state machine Task 10: the spawn layer's ghost.repel (machine/spawn.js)
    for (const g of repelled) MACH.value("spawn", "ghost", "repel", w, g);
    w.killHeroes(victims, out.cool);
  }
  // bombs Task 5 (Ruling 13): the one death path, shared by killCheck and
  // the bombs plugin's flameHits. victims: [{h, by}] (by: the deadTo marker);
  // cool: the pass asked to fail the attempt (see resolveEnd). A function,
  // not state: not serialized.
  // Economy Task 4: first the lifecycle's hero.spare (subject {hero}): a
  // row that answers true (the mission plugin's useRescue) spares the hero;
  // only the rest die. Returns the victims that really died.
  const spared = (q) => MACH.value("lifecycle", "hero", "spare", w, { hero: q.h }) === true;
  w.killHeroes = function(all, cool){
    const victims = all.filter((q) => !spared(q));
    // state machine Task 13: the lifecycle layer's hero.die (alive and
    // moving false, the death marker), subject {hero, by}
    for (const q of victims) MACH.value("lifecycle", "hero", "die", w, { hero: q.h, by: q.by });
    // artifacts Task 2 (spec §6.5: only death resets hp): a real victim's hp
    // goes back to the start, so every later revive (a seat in/back, a
    // reseat) brings it back whole; a spared hero never got here
    for (const q of victims) q.h.hp = NUM.HERO_HP;
    // Siege Task 16: the plugins' follow-up per death (siege: counter, flags)
    for (const q of victims) for (const f of HK.onHeroDie) f(w, q.h);
    if (victims.length) resolveEnd(cool);
    return victims;
  };

  // artifacts Task 2 (spec §6.5): a hit that takes life points. source
  // "bomb" | "shot"; by: the deadTo marker if it kills. In order: a shield
  // window (siege, mission safe) blocks it all; the lifecycle's hero.hurt
  // rows (subject {hero, amount, source}) answer what is left over (no row:
  // the full amount); nothing left = "none"; the source's kill rule or hp at
  // 0 kill through killHeroes (a rescue spares: "hurt", hp as the rescue
  // left it); otherwise the rest comes off hp. -> "none" | "hurt" | "died".
  // A dead hero takes nothing ("none": no second hero.die). An unknown
  // source throws. The kill rule per source reads this world's numbers
  // (BOMB_KILLS: 0/1).
  const KILLS = { bomb: () => !!NUM.BOMB_KILLS, shot: () => false };
  const NO_HURT = "none", HURT = "hurt", DIED = "died";
  const HURT_COOL = false;                    // a hurt death asks no cooldown
  w.hurtHero = function(h, amount, source, by){
    if (!Object.hasOwn(KILLS, source)) throw new Error("hurtHero: unknown source " + source);
    if (!h.alive || shieldOn(w, h)) return NO_HURT;
    const left = MACH.value("lifecycle", "hero", "hurt", w, { hero: h, amount, source }) ?? amount;
    if (left <= 0) return NO_HURT;
    if (KILLS[source]() || h.hp - left <= 0){
      const died = w.killHeroes([{ h, by }], HURT_COOL).some((q) => q.h === h);
      return died ? DIED : HURT;
    }
    h.hp -= left;
    return HURT;
  };
  return { killCheck };
}

export { installDeaths };
