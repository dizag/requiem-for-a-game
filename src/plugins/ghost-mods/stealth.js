// ghost-mods / stealth — STEALTH (ghost modifiers Task 3): a ghost the
// attackers do not see on their minimap. It only tags the ghost "stealth"
// (the ghostTemplate row ghost.tags, ./index.js); who sees it where is the View's visibility layer
// (src/config/layers/visibility.json via src/core/visibility.js): in the
// maze everyone sees it, on the minimap only the maze's owner (its seat or
// its commander tab). No state, no w.rnd() draw, no effect on the sim.
// Pure: no DOM, no Math.random, no time.
const TAGS = Object.freeze(["stealth"]);

function tags(){
  return TAGS;
}

export default Object.freeze({ tags });
