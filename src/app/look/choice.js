// src/app/look/choice.js — which look the page draws (owner 2026-12-14). The
// address first: ?render=city (with ?look=<name>, else the default city),
// any other ?render= value is the classic 2D, a ?look=<name> alone is that
// city; then the look saved in Settings; then the default city
// (CITY_LOOKS.fallback, the day one). Pure: no DOM, no storage.
//   chooseLook(get, saved, {query, looks, choice}) -> a name of choice.order

const known = (name, looks, choice) =>
  typeof name === "string" && (name === choice.classic || Object.hasOwn(looks.list, name));

/** get: (key) -> the address's value or null; saved: the stored name or null. */
export function chooseLook(get, saved, { query, looks, choice }){
  const render = get(query.key), named = get(looks.key);
  if (render !== null && render !== query.value) return choice.classic;
  if (render !== null || named !== null) return Object.hasOwn(looks.list, named ?? "") ? named : looks.fallback;
  return known(saved, looks, choice) ? saved : looks.fallback;
}
