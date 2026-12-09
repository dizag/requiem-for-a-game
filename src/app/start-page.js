// src/app/start-page.js — Market final fix I1: the page's first screen, by
// what the address asks.
//   startPage(params, o): dev=visit -> o.visit(); a ?room -> o.room();
//     else the lobby: o.lobby.open(), then o.line() opens the lobby line
//     (signals.ensurePresence(true): econ-only for a non-owner, so no
//     {t:"home"} and no square). Without it nothing opened the line on a
//     fresh load, so a reload at the market never asked where I am.
//   marketAsking(open) -> an openPresence that asks {t:"market"} on every
//     new lobby line (Market T8): the relay's answer reopens the market page.
const ROUTES = {
  visit: (o) => o.visit(),
  room:  (o) => o.room(),
  lobby: (o) => { o.lobby.open(); o.line(); },
};
const routeOf = (params) => (params.dev === "visit" ? "visit" : params.room ? "room" : "lobby");

export function startPage(params, o){
  ROUTES[routeOf(params || {})](o);
}

export function marketAsking(open){
  return (onMsg, opt) => {
    const p = open(onMsg, opt);
    p.market();
    return p;
  };
}
