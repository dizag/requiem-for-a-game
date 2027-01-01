// src/app/loop-frame.js — one frame of the loop: step, the death banner and
// exit timer, the conquest win / round end, the View to render and HUD.
import { buildView } from "../core/view.js";
import { clampFollow } from "./follow.js";
import { t } from "../lang/index.js";
import { WIN_MENU_MS, otherWin } from "./loop-rules.js";
import { ordersOf } from "./audio/orders-of.js";
import { ghostsMine } from "./ghosts-mine.js";
import { createGateSight } from "./gates/near.js";
import { myGates } from "./gates/mine.js";
import { createGatePair, parkedSide } from "./gates/pair.js";
import { alarms } from "./guards/alarm.js";

// L: createLoop's context (S = its state); adds this part's functions to L
export function installFrame(L) {
  const { S, net, render, hud, hooks, now, DEATH_EXIT_MS } = L;
  const pair = createGatePair({ net });   // the portals somebody is near on the other side
  const sight = createGateSight();   // the portals with a ship close by (a picture only)
  // the frame's own time (loop-clock.js): the drawing moves by the screen's frames (loop-draw.js)
  const frameMs = () => S.frameMs ?? (typeof performance !== "undefined" ? performance.now() : now());
  // ---- one frame ----
  // the banner names the killer through the language file; the core's
  // marker (h.deadTo) is a key with its arguments ({key: "by.ghost"} or
  // {key: "by.heroPowered", n}), null while nobody killed the hero
  const KILLER = { true: (by) => t(by.key, by), false: () => "" };
  const killerName = (by) => KILLER[!!(by && by.key)](by);
  function deathText(){
    if (L.notDead()) return "";       // parked at a portal / due back by BACK: no death
    const left = S.deathAt && L.netSeat() && !L.netDead()
      ? Math.ceil((DEATH_EXIT_MS - (now() - S.deathAt)) / 1000) : 0;
    const mh = S.seat >= 0 ? S.world.heroes[S.seat] : null;
    const by = mh && !mh.alive ? L.killerName(mh.deadTo) : "";
    return t("death.banner") + (by ? " · " + t("death.by", { by }) : "") +
      (left > 0 ? " · " + t("death.leaving", { s: left }) : "");
  }
  // while my hero lies dead in a running round: {text: the banner (the
  // harness's DEATH_TXT), by: the core's killer marker}; else null
  function deathNow(){
    const mh = S.seat >= 0 ? S.world.heroes[S.seat] : null;
    return S.world.state === "play" && mh && !mh.alive && !L.notDead()
      ? { text: L.deathText(), by: mh.deadTo } : null;
  }
  // world-map Task 10: my hero is parked at a portal (the app's word)
  const isAway = () => !!(hooks.away && hooks.away());
  // a down hero that is not dead: parked at a portal, or (review m6) due
  // back by its BACK after a late join / takeover — no banner, no exit timer
  const notDead = () => L.isAway() || L.reviving();
  function afterStep(){
    if (net && L.netDead() && !S.deadFired){
      S.deadFired = true;
      if (hooks.onDead) hooks.onDead(net.status().msg);
    }
    const mh = S.seat >= 0 ? S.world.heroes[S.seat] : null;
    // not a death: parked at a portal, or (review m6) a hero that has yet
    // to come back by its BACK — no exit timer, and a started one resets
    const away = L.notDead();
    if (S.world.state === "play" && mh && !mh.alive && !away){
      if (!S.deathAt) S.deathAt = now();
      else if (!S.exited && L.netSeat() && !L.netDead() && now() - S.deathAt > DEATH_EXIT_MS){
        S.exited = true;
        if (hooks.onExit) hooks.onExit();
      }
    } else if ((mh && mh.alive) || away) S.deathAt = 0;
    if (!S.opened) return;
    L.claimWin();                     // my conquest win: the owned maze, no button
    if (otherWin(S.world, S.seat)) S.cqWinAt = 0;
    else if (S.world.cq && S.world.state === "win"){
      if (!S.cqWinAt) S.cqWinAt = now();
      else if (S.cqWinAt > 0 && now() - S.cqWinAt > WIN_MENU_MS){
        S.cqWinAt = -1;
        if (hooks.onEnd) hooks.onEnd();
      }
    } else {
      S.cqWinAt = 0;
      const end = S.world.state === "over" || S.world.state === "win";
      if (end && !S.endFired && hooks.onEnd) hooks.onEnd();
      S.endFired = end;
    }
  }
  function frame(dt){
    dt = Math.min(250, Math.max(0, dt));
    try {
      if (!net) L.runSolo(dt);
      else if (!L.pumping()) L.runNet(dt);   // a page pumps the net on its own clock (loop-pump.js)
      if (hooks.frame) hooks.frame();     // before afterStep: away() is this frame's
      L.afterStep();
      const st = net ? net.status() : null;
      // desktop Task 4: a fixed-north camera never turns (S.camA stays as it is)
      const north = !!render.camera && render.camera() === "fixed-north";
      // the drawn actors move, and the camera turns behind the DRAWN hero it follows (loop-draw.js)
      const followed = S.world.heroes[S.seat] ? S.seat : clampFollow(S.world.heroes, S.follow);
      S.camA = L.drawStep(frameMs(), dt, followed, north);
      // Task 19: the commander = a watcher of a maze this tab owns (the app
      // knows which: hooks.commander); its commands go out as XC. The View
      // shows it the ghosts as it does the owner's seat (a STEALTH one on
      // the minimap too).
      const commander = !!net && S.opened && !!st.watch && !L.netDead() &&
        !!(hooks.commander && hooks.commander());
      const v = buildView(S.world, S.seat, {
        net: st ? { dead: st.dead, watch: st.watch, lobby: !S.opened } : undefined,
        camera: { angle: S.camA },
        deathText: L.deathText(),
        panelOpen: !!(hooks.panelOpen && hooks.panelOpen()),
        commander,
        follow: clampFollow(S.world.heroes, S.follow),
      });
      S.lastView = v;
      const drawn = L.drawView(v, S.camA);
      render.frame(drawn, 1, { away: L.notDead(), calm: ghostsMine(drawn), at: frameMs(), gates: pair.join(sight.step(drawn, S.world.numbers), drawn, { numbers: S.world.numbers, parked: parkedSide(S.world, S.seat) }), myGates: myGates(drawn),
                                              alarms: alarms(drawn, { commander }),
                                              lift: hooks.logCover ? hooks.logCover() : 0 });   // the log's share: the hints go above it
      const sg = S.world.mode === "owned" && S.world.layerState && S.world.layerState.siege;
      hud.update(v, { owned: !!(st && st.owned) || !!(hooks.owned && hooks.owned()),
                      away: L.notDead(),        // parked / due back: no death (the event log)
                      orders: ordersOf(S.world), // the ghosts' ambush / flee events (the sound; a read only)
                      net: st ? st.msg : t("hud.solo"),
                      cmd: !net || (L.netSeat() && !L.netDead()) || commander,
                      commander,
                      siege: sg ? { flags: sg.flags.slice(), eaten: sg.eaten.slice(), need: sg.need } : null });
    } catch (e){ S.world.loopErr = String((e && e.stack) || e); }
  }
  Object.assign(L, { killerName, deathText, deathNow, isAway, notDead, afterStep, frame });
}
