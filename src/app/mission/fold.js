// src/app/mission/fold.js — the delivery window's minimized / expanded choice.
// Pure state + a storage port ({getItem, setItem}, e.g. localStorage; may be
// null or throw — then the choice lives only while the page lives).
const KEY = "pac.mission.folded";
const SAVE = { true: "1", false: "0" };

export function createFold(storage = null, key = KEY){
  let folded = false;
  try { folded = storage?.getItem(key) === SAVE.true; } catch { /* no storage: stay expanded */ }
  const set = (v) => {
    folded = !!v;
    try { storage?.setItem(key, SAVE[folded]); } catch { /* ignore */ }
    return folded;
  };
  return { get folded(){ return folded; }, set, toggle: () => set(!folded) };
}
