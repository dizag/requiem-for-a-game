// src/app/wait/loading-screen.js — owner 2026-12-12: "the loading should be one component with a listener".
// Everything the page shows while something loads lives here, in one state:
//   · the start screen while the 3D models come (preloader.js draws it);
//   · the spinner over the game while a picked maze opens (index.html's #stageWait).
// The other parts only report what happened, through on(event, data); this changes the one state and
// paints both pieces from it every time, so no path can leave one of them on. Parts that care (the
// lobby's LOADING line, the models gate) listen with watch(fn).
//   events: "models" {done, all, items} (render.watchModels; {all: 0}: nothing to load) · "pick" (a maze
//           picked) · "shown" (a View drawn: every frame, cheap) · "stopped" (refused, the lobby opened,
//           the pick failed) · "capped" (inside: the spinner's time is up)
//   o.start: {draw(progress), hide()} · o.stage: the element over the game · o.label: its text
//   o.now() -> ms · o.after(ms, fn): a timer · o.maxMs: the longest the spinner turns (config wait.maxMs)

const STEPS = {
  models:  (s, p) => ({ ...s, progress: p, modelsIn: p.done >= p.all }),
  pick:    (s, _, now) => ({ ...s, pickAt: now }),
  shown:   (s) => ({ ...s, pickAt: null }),
  stopped: (s) => ({ ...s, pickAt: null }),
  capped:  (s, at) => (s.pickAt === at ? { ...s, pickAt: null } : s),   // only the pick that set the timer
};

export class LoadingScreen {
  #o; #s = { progress: null, modelsIn: false, pickAt: null }; #fans = [];

  constructor(o){
    this.#o = o;
    o.stage.textContent = o.label;
    this.#paint();
  }

  /** the listener: something happened (see the header) */
  on(event, data = null){
    if (event === "shown" && this.#s.pickAt === null) return;      // every frame: nothing waits
    const step = STEPS[event];
    if (!step) return;
    this.#s = step(this.#s, data, this.#o.now());
    if (event === "pick"){ const at = this.#s.pickAt; this.#o.after(this.#o.maxMs, () => this.on("capped", at)); }
    this.#paint();
  }

  /** fn(state) now and after every change; state: {models: progress while coming | null, modelsIn, spinning} */
  watch(fn){ this.#fans.push(fn); fn(this.#public()); }

  /** the lobby the session opener reaches: a refusal or the lobby itself ends the wait */
  guard(lobby){
    return {
      setOwned: (...a) => lobby.setOwned(...a),
      setRefused: (k) => { if (k) this.on("stopped"); lobby.setRefused(k); },
      open: () => { this.on("stopped"); lobby.open(); },
    };
  }

  #spinning(){ const at = this.#s.pickAt; return at !== null && this.#o.now() - at < this.#o.maxMs; }

  #public(){
    const s = this.#s;
    return { models: s.modelsIn ? null : s.progress, modelsIn: s.modelsIn, spinning: this.#spinning() };
  }

  #paint(){
    const s = this.#s, o = this.#o;
    if (s.progress && s.progress.all) o.start.draw(s.progress);
    if (s.modelsIn) o.start.hide();
    o.stage.hidden = !this.#spinning();
    const p = this.#public();
    for (const fn of this.#fans) fn(p);
  }
}
