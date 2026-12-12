// render-three-city/look-input.js — the mouse on the city's surface, for the desktop camera
// (look-around.js holds the numbers): the wheel (or a touchpad's two fingers / pinch) zooms, a
// held left button drags the view, a double click resets it. Only while `active()` (the north-up
// camera); otherwise the events pass untouched. Steering stays on the keys.

export class LookInput {
  /** @param {HTMLCanvasElement} el  @param {{active:()=>boolean, zoom:(n:number)=>void, drag:(dx:number,dy:number)=>void, reset:()=>void}} on */
  constructor(el, on) {
    this.el = el; this.on = on; this.from = null;
    this.handlers = {
      wheel: (e) => this.#wheel(e), pointerdown: (e) => this.#down(e), pointermove: (e) => this.#move(e),
      pointerup: (e) => this.#up(e), pointercancel: (e) => this.#up(e), dblclick: () => this.#reset(),
    };
    for (const [k, f] of Object.entries(this.handlers)) el.addEventListener(k, f, k === "wheel" ? { passive: false } : undefined);
  }

  #wheel(e) {
    if (!this.on.active()) return;
    e.preventDefault();
    this.on.zoom(Math.sign(e.deltaY) * Math.min(3, Math.abs(e.deltaY) / 100 || 1));
  }

  #down(e) {
    if (!this.on.active() || e.button !== 0 || e.pointerType === "touch") return;
    this.from = { x: e.clientX, y: e.clientY };
    this.el.setPointerCapture?.(e.pointerId);
  }

  #move(e) {
    if (!this.from) return;
    const r = this.el.getBoundingClientRect(), k = this.el.height / Math.max(1, r.height);  // CSS px -> surface px
    this.on.drag((e.clientX - this.from.x) * k, (e.clientY - this.from.y) * k);
    this.from = { x: e.clientX, y: e.clientY };
  }

  #up(e) { if (this.from) this.el.releasePointerCapture?.(e.pointerId); this.from = null; }

  #reset() { if (this.on.active()) this.on.reset(); }

  dispose() { for (const [k, f] of Object.entries(this.handlers)) this.el.removeEventListener(k, f); }
}
