// input-bot/bot.js — a scripted Input (B0 T14), for tests and probes: the
// harness's direct turn()/start() of the old page (pac-harness.js) without
// page globals. emit(intent) sends one intent now; opts.policy(world, seat)
// -> Intent[] is asked by the loop right before each tick it steps (poll),
// so a policy steers exactly like a driver calling setWant before stepTick.

/** @type {import("../../ports/input.js").CreateInput} */
function createBot(opts){
  const policy = (opts && opts.policy) || null;
  let cb = null;
  const emit = it => { if (cb) cb(it); };
  return {
    onIntent(f){ cb = f; },
    poll(w, seat){ if (policy) for (const it of policy(w, seat) || []) emit(it); },
    emit,
    dispose(){ cb = null; },
  };
}

export { createBot };
