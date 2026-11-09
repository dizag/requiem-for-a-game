"use strict";
/* ---------- тестово гърло (v2-съвместими мерни единици: клетки/ms) ----
   snap/ghostsRaw връщат КЛЕТКИ (делить на S), step яжда sim ms като
   цели tick-ове, traceOn дава iterator с координати в клетки. turn() е
   ПОСОКОВИЯТ API: мърда want веднага, без dbl-детекция (бот вериги!). */
if (typeof window !== "undefined"){
  window.__PAC = {
    CELL, ANCHOR,
    init(seed){ newWorld(seed); },
    maze(){ return world.COLS + "x" + world.ROWS + ":" +
      (() => { let h = 2166136261 >>> 0;
               for (let i = 0; i < world.maze.length; i++){
                 h ^= world.maze[i]; h = Math.imul(h, 16777619) >>> 0; }
               return h >>> 0; })(); },   // за e2e: еднакарва ли е картата?
    start(){ startGame(); },
    turn(dir){
      if (!world || world.state !== "play"){ startGame(); return; }
      const h = world.heroes[0];
      h.lastTurnDir = dir;
      h.want = (h.want + (dir < 0 ? 3 : 1)) % 4;
    },
    tapTurn,
    step(ms){ return runSim(ms); },
    net: {   // харнес-кука за двата browser e2e (една машина ≠ две машини)
      // closeMenu: харнесът подминава модала — той не бива да остава
      // визуално отгоре, когато тестът пуска мрежата директно.
      open(code, url, opts){ newWorld(); HERO = 0; NET = null; closeMenu(); netStart(code || "E2E", url, opts); },
      stat(){ return NET ? { tick: world.tick, state: world.state, dead: NET.dead,
              gone: NET.gone, hero: HERO, acc: acc, stall: NET.stalled,
              exec: NET.ls ? NET.ls.execTick : -1,
              paused: NET.ls ? NET.ls.paused : false,
              held: NET.ls ? NET.ls.held : false,
              hash: world.tickHash() } : null; },
      leave(){
        if (NET && NET.ws && NET.ws.readyState === 1){
          try { NET.ws.send(JSON.stringify({ t: "leave" })); } catch (e) {}
        }
      },
      tap(dir){ tapTurn(dir); },
      // --- observability (за мен и за регресионния тест, не за играча) ---
      wire(n){ return NET ? NET.wire.slice(-(n || 30)) : []; },
      drop(b){ if (NET) NET.drop = !!b; },
      // цялата вектор-позиция: за сравнение между машина/браузър на ЕДНАКВИ
      // тикове. x/y са само моят герой — при N>2 това не стига.
      probe(){ const h = world && world.heroes && world.heroes[HERO];
        if (!NET || !h) return { tick: world ? world.tick : -1, ready: false };
        return { tick: world.tick, state: world.state, dead: NET.dead,
                 hero: HERO,
                 hs: world.heroes.map(q => [+(q.x / S).toFixed(2),
                                            +(q.y / S).toFixed(2),
                                            q.alive ? 1 : 0]),
                 x: +(h.x / S).toFixed(2), y: +(h.y / S).toFixed(2), dir: h.h,
                 hash: world.tickHash(), exec: NET.ls ? NET.ls.execTick : -1,
                 lead: NET.ls ? (world.tick - NET.ls.execTick) : 0,
                 paused: NET.ls ? NET.ls.paused : false,
                 held: NET.ls ? NET.ls.held : false,
                 stall: NET.stalled, dropN: NET.dropN,
                 sent: NET.wire.filter(w => w.d === "tx").length,
                 got: NET.wire.filter(w => w.d === "rx").length,
                 hist: Array.from(NET.ownH || []).slice(-60),
                 tail: NET.wire.slice(-20) }; }
    },
    st: () => world.state,
    msg: () => world.msg,
    cell(x, y){ return world.cell(Math.round(x), Math.round(y)); },
    err: () => world.loopErr,
    snap(){
      const h = world.heroes[0];
      return { state: world.state, x: h.x / S, y: h.y / S, h: h.h,
               want: h.want, moving: h.moving, camA, camTarget: h.camTarget,
               score: h.score, dist: world.dots0 - world.dots.size };
    },
    ghostsRaw: () => world.ghosts.map(g => ({ x: g.x / S, y: g.y / S, h: g.h,
                                              moving: g.moving, rest: g.rest })),
    ghostSet(i, x, y, h, rest){ world.ghostSet(i, x, y, h, rest); },
    setPos(x, y, h){ world.setPos(0, x, y, h); },
    traceOn(){
      world.trace = [];
      const conv = () => world.trace.map(([x0, y0, x1, y1, side]) =>
        [x0 / S, y0 / S, x1 / S, y1 / S, side]);
      return {
        get length(){ return world.trace.length; },
        filter(f){ return conv().filter(f); },
        map(f){ return conv().map(f); },
        find(f){ return conv().find(f); },
        some(f){ return conv().some(f); },
        slice(a, b){ return conv().slice(a, b); },
        forEach(f){ conv().forEach(f); },
        [Symbol.iterator](){ return conv()[Symbol.iterator](); }
      };
    }
  };
}
