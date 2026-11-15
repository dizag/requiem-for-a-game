// core-cmds — the built-in plugin for commands no other plugin owns (net
// protocol §6.2):
//  {k:"own"}: the owner turns a won conquest maze into its owned shape
//    (moved from sim.js applyCmd with the same checks). The effect is the
//    core's w.enterOwned, shared with createWorld({owned:true}).
//  {k:"exit"} (§6.1): a seat whose hero is alive leaves the scene through
//    the core's seat event w.applySys(seat, {k:"out"}); the relay's later
//    "out" for that seat finds it already out.
// Pure: no DOM, no time, no w.rnd().

const cmds = {
  own: {
    check(w, seat){
      return w.mode === "conquest" && w.state === "win" && !!w.conquered &&
        seat === w.ownerSeat;
    },
    apply(w){ w.enterOwned(); },
  },
  exit: {
    check(w, seat){
      const h = w.heroes[seat];
      return !!h && h.alive === true;
    },
    apply(w, seat){ w.applySys(seat, { k: "out" }); },
  },
};

export default {
  id: "core-cmds", version: 1,
  dims: [],
  layers: [],
  kinds: [],
  rules: [],
  actions: {},
  templates: [],
  hooks: {},
  cmds,
};
