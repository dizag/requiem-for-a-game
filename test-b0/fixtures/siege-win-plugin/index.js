// siege-win-plugin — a TEST-ONLY plugin (siege Task 21): the 3-tab browser
// gate (test-b0/test-siege.py) needs an attacker to win without eating 75%
// of the dots by hand. Never in STD_PLUGINS or REGISTRY: the page loads it
// only behind ?plugins=siegewin (src/plugins/index.js TEST_PLUGINS), the
// relay only via PAC_TEST_PLUGINS. (package.json here marks this folder ESM:
// the repo root is commonjs and the relay require()s this file.)
//  * command {k:"siegeWin"}: an alive foreign hero in an owned maze gets
//    eaten[seat] = need and all four tower flags. It is a command, so it
//    rides the lockstep path (stamped at a tick, applied by every tab and by
//    the relay's reference world); the siege's own onTick then takes the
//    maze at the start of the next tick (win, w.out {k:"owner"}).
// No layer, no hook, no rule: the golden tickHash and play never see it.
// Pure: no DOM, no time, no Math.random.
const cmds = {
  siegeWin: {
    check(w, seat){
      const s = w.layerState && w.layerState.siege, h = w.heroes[seat];
      return w.mode === "owned" && !!s && seat !== w.ownerSeat && !!h && h.alive;
    },
    apply(w, seat){
      const s = w.layerState.siege;
      s.eaten[seat] = s.need;
      s.flags.fill(seat);
    },
  },
};

export default {
  id: "siegewin", version: 1,
  dims: [], layers: [], kinds: [], rules: [],
  actions: {}, templates: [], hooks: {}, cmds,
};
