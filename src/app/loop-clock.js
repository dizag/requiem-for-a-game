// src/app/loop-clock.js — the loop's clock (pac-loop.js): rAF plus the
// 40 ms watchdog, stop, and live (the round still runs for this seat).
// With frames on, the net runs on its own clock (loop-pump.js), started and
// stopped with the frames.

// L: createLoop's context (S = its state); adds this part's functions to L
export function installClock(L) {
  const { S, net, o } = L;
  // ---- clock (pac-loop.js) ----
  function start(opt){
    const frames = !(opt && opt.frames === false) && typeof requestAnimationFrame === "function";
    S.running = true;
    if (frames){
      let prev = performance.now(), lastWall = prev;
      const raf = () => {
        S.rafId = requestAnimationFrame((t) => {
          if (!S.running) return;
          lastWall = performance.now();
          const dt = Math.min(100, Math.max(0, t - prev)); prev = t;
          S.frameMs = t;                  // the screen's own time of this frame (smooth.js, the camera)
          L.frame(dt);
          raf();
        });
      };
      raf();
      S.dogId = setInterval(() => {
        const n = performance.now();
        if (S.running && n - lastWall > 600){
          const dt = Math.min(100, n - lastWall) || 40;
          lastWall = n; prev = n; S.frameMs = n;
          L.frame(dt);
        }
      }, 40);
      L.pumpStart();                    // the net on its own clock, apart from the drawing (loop-pump.js)
    }
    return net ? L.open() : Promise.resolve({ seat: 0, N: 1, seed: o.seed >>> 0 });
  }
  function stop(){
    S.running = false;
    if (S.rafId && typeof cancelAnimationFrame === "function") cancelAnimationFrame(S.rafId);
    if (S.dogId) clearInterval(S.dogId);
    S.rafId = S.dogId = 0;
    L.pumpStop();
  }
  // live = the round still runs for this seat (the adapter's reconnect test,
  // pac-net.js onclose live())
  function live(){
    return S.world.state === "play" ||
      (!!S.world.cq && (S.world.state === "cool" || S.world.state === "ready" || S.world.state === "win"));
  }
  Object.assign(L, { start, stop, live });
}
