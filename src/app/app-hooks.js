// src/app/app-hooks.js — SOLID split Task 16: window.__PAC_APP, the hooks
// the browser checks read (no game state is kept outside state.cur), moved
// from main.js as they were; loop() / netApi() / exit() are for the test
// harness (src/harness/pac.js).
//   o.state: PageState; o.opener: SessionOpener; o.play(pick);
//   o.exitRoom(); o.lobby; o.alertBar: code(); o.render: toScreen;
//   o.canvas() -> the <canvas id="cv">
export function appHooks({ state, opener, play, exitRoom, lobby, alertBar, render, canvas }){
  return { world: () => state.cur && state.cur.loop.world(), seat: () => state.cur && state.cur.loop.seat(),
           net: () => state.cur && state.cur.net && state.cur.net.status(), play, lobby,
           loop: () => state.cur && state.cur.loop, netApi: () => state.cur && state.cur.net,
           exit: exitRoom,
           // a world point (cells) -> client px on the canvas
           screenOf(wx, wy){
             const v = state.cur && state.cur.loop.view(), cv = canvas();
             if (!v || !render.toScreen) return null;
             const p = render.toScreen(v, wx, wy), r = cv.getBoundingClientRect();
             if (!p) return null;
             return [r.left + p[0] * r.width / cv.width, r.top + p[1] * r.height / cv.height];
           },
           lastSnap: () => state.lastSnap,
           siege: () => ({ mine: [...state.mine], home: state.homeCode, cur: state.curCode,
                           alert: alertBar.code(), presence: !!state.presence }),
           solo: (seed) => { lobby.close(); const l = opener.soloNow(seed); l.start(); return l; } };
}
