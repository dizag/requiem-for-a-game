// src/core/hunts.js — has a ghost found a ship, and is it after it? One fact
// for the View (view.js, ViewGhost.hunts), read from the ghost's own state
// (config/layers/states.json), the very one that steers it
// (machine/ghost-aim.js): nothing is decided here, nothing is kept.
//   chasing    (classic, conquest)  the nearest ship is near enough: yes
//   defending  (owned)              an intruder is near enough: yes
//   obeying    (owned)  an order leads it: the plugin that gave it says
//   templated  (owned)  its template leads it: the template's plugin says
//   any other (roaming, scattered, frightened, eaten): no
// A plugin answers through its own `hunts`, {state: fn(w, g) -> boolean};
// asked only while the ghost is in that state.
// Pure: a read of the world, no w.rnd() draw, no state, in no hash.
const ALWAYS = () => true;
const saidBy = (state) => (w, g, plugins) => plugins.some((p) => p.hunts?.[state]?.(w, g) === true);

const BY_STATE = Object.freeze({
  chasing: ALWAYS,
  defending: ALWAYS,
  obeying: saidBy("obeying"),
  templated: saidBy("templated"),
});
const STATES = Object.freeze(Object.keys(BY_STATE));

/** @param {Object} w the world  @param {Object} g its ghost  @param {Array<Object>} plugins  @returns {boolean} */
export const hunts = (w, g, plugins) =>
  !g.eaten && w.machine.states(w, g, STATES).some((s) => BY_STATE[s]?.(w, g, plugins) === true);
