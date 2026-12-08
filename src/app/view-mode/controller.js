// src/app/view-mode/controller.js — desktop mode Task 7: applies the model's
// view to the page. apply(): body.dataset.view, the renderer's camera, and on a
// change of view the input set (the old set disposed before the new one is
// built), then each part's mobile() / desktop() (the canvas surface, the event-log
// dock), then the toggle view's paint. A media change (the mouse came or went)
// applies again, so a mouse gone in desktop is back in mobile.
//   o.model: ViewModel; o.body: {dataset}; o.sets: {mobile, desktop} -> Input[];
//   o.render: {setCamera}; o.view: {paint({view, canToggle})} or none;
//   o.media: a MediaQueryList (or none); o.parts: [{mobile(), desktop()}].
// inputs() -> [one relay Input]: the loop subscribes to it once (LoopMaker
// reads inputs() per loop) and the relay hands that handler to every set
// built later, so a switch mid-game needs nothing from the loop.

const CAMERA = { mobile: "follow-rotate", desktop: "fixed-north" };

// fn() calls table[view()]() — a row per view (main.js: the EXIT button)
export const byView = (view, table) => (...a) => table[view()](...a);

export function createViewMode({ model, body, sets, render, view = null, media = null, parts = [] }){
  let shown = null, cur = [], cb = null;
  const relay = {
    onIntent(f){ cb = f; for (const i of cur) i.onIntent(f); },
    poll(w, seat){ for (const i of cur) if (i.poll) i.poll(w, seat); },
    dispose(){},
  };
  const paint = () => { if (view) view.paint({ view: shown, canToggle: model.canToggle() }); };
  function swap(v){
    for (const i of cur) i.dispose();
    cur = sets[v]();
    if (cb) for (const i of cur) i.onIntent(cb);
    for (const p of parts) p[v]();
    shown = v;
  }
  function apply(){
    const v = model.view();
    body.dataset.view = v;
    render.setCamera(CAMERA[v]);
    if (v !== shown) swap(v);
    paint();
  }
  const onMedia = (e) => { model.setMouse(!!(e && e.matches)); apply(); };
  if (media && media.addEventListener) media.addEventListener("change", onMedia);
  apply();
  return {
    inputs: () => [relay],
    view: () => shown,
    toggle(){ model.toggle(); apply(); return shown; },
    paint,
    dispose(){
      if (media && media.removeEventListener) media.removeEventListener("change", onMedia);
      for (const i of cur) i.dispose();
      cur = []; cb = null;
    },
  };
}
