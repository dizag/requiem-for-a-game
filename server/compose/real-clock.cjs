// real-clock.cjs — realClock(): the relay's real clock (Date.now and the
// timers), the one every part takes as `clock` (tests give a fake one).
/* Final fix wave: moved out of net-server.js's startServer so the
   composition root stays under ~300 lines (ruling R-P1). A fresh object per
   call: no module-level mutable state. */
"use strict";

const realClock = () => ({
  now: () => Date.now(),
  setTimeout: (...a) => setTimeout(...a), clearTimeout: (t) => clearTimeout(t),
  setInterval: (...a) => setInterval(...a), clearInterval: (t) => clearInterval(t),
});

module.exports = { realClock };
