// src/app/look/pick.js — the look the player picks in Settings (owner
// 2026-12-14): saved in the browser's storage, then the page opens again at
// its address without the look's words (?render=, ?look=), so the saved one
// is drawn and nothing of the old look stays. A blocked storage still goes.
//   createLookPick({storage, key, href, go, drop}) -> {saved(), pick(name)}

/** href without the drop keys in its query. Pure. */
export function addressWithout(href, drop){
  const u = new URL(href);
  for (const k of drop) u.searchParams.delete(k);
  return u.toString();
}

export function createLookPick({ storage, key, href, go, drop }){
  return {
    saved(){ try { return storage ? storage.getItem(key) : null; } catch (e){ return null; } },
    pick(name){
      try { if (storage) storage.setItem(key, name); } catch (e){}
      go(addressWithout(href(), drop));
    },
  };
}
