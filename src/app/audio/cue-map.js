// src/app/audio/cue-map.js — the dispatch table: a game event's name -> the
// function that plays its cue on the audio port. The table is the only
// place that says which event sounds like what (the cue names are keys of
// the adapter's cue table, src/adapters/audio-webaudio/cue-table.js).
//   createSounds(audio) -> {event(name), names()}; an unknown name is ignored.
const PELLET_CUES = Object.freeze(["pelletA", "pelletB"]);   // dots sound in turn

export function createSounds(audio){
  const cue = (name) => () => audio.cue(name);
  let n = 0;
  const TABLE = {
    pellet: () => audio.cue(PELLET_CUES[n++ % PELLET_CUES.length]),
    power: cue("power"),
    ghostEaten: cue("ghostEaten"),
    died: cue("die"),
    ambush: cue("ambush"),
    flee: cue("flee"),
    conquered: cue("conquered"),
    lost: cue("lost"),
    cleared: cue("conquered"),
    order: cue("order"),
    delivered: cue("delivered"),
    siegeAlert: cue("alert"),
  };
  return {
    event(name){ if (Object.hasOwn(TABLE, name)) TABLE[name](); },
    names: () => Object.keys(TABLE),
  };
}
