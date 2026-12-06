// src/app/worldmap/pulse.js — remote command Task 3: the world map's frame
// pulse. While the map is wanted (open and a maze under attack on it) it
// calls paint(now) on every animation frame; it stops by itself when not
// wanted. raf and now are handed in (tests drive them by hand).
//   createPulse({raf, now, wanted, paint}) -> {kick}
//   kick(): (re)check wanted(); starts the loop if wanted and not running.
function createPulse({ raf, now, wanted, paint }){
  let running = false;
  function frame(){
    const go = wanted();
    running = go;
    if (!go) return;
    paint(now());
    raf(frame);
  }
  function kick(){
    if (running || !wanted()) return;
    running = true;
    raf(frame);
  }
  return { kick };
}

export { createPulse };
