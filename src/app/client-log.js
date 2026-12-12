// src/app/client-log.js — owner 2026-12-12: what a phone's page goes through, on the relay's console
// (POST /client-log; the relay prints it only where PAC_CLIENT_LOG=1). Rare lines only: errors, a
// lost video card, a reload, and each maze pick with how long its "Loading…" stayed.
//   o.post(url, body): sendBeacon or fetch; o.id: the page's id; o.now(): ms

export class ClientLog {
  #post; #id; #now; #t0;

  constructor({ post, id, now }){ this.#post = post; this.#id = id; this.#now = now; this.#t0 = now(); }

  say(line){
    const s = ((this.#now() - this.#t0) / 1000).toFixed(1) + "s " + line;
    try { this.#post("/client-log", JSON.stringify({ id: this.#id, lines: [s] })); } catch (e) { /* never in the way */ }
  }

  /** window errors, rejections, a lost WebGL context on canvas */
  watch(win, canvas){
    win.addEventListener("error", (e) => this.say("error " + (e.message || e) + " @" + (e.filename || "") + ":" + (e.lineno || "")));
    win.addEventListener("unhandledrejection", (e) => this.say("rejection " + String((e.reason && (e.reason.stack || e.reason.message)) || e.reason)));
    win.addEventListener("pagehide", () => this.say("page leaves"));
    if (canvas){
      canvas.addEventListener("webglcontextlost", () => this.say("video card LOST"));
      canvas.addEventListener("webglcontextrestored", () => this.say("video card back"));
    }
    this.say("page open " + (win.navigator ? win.navigator.userAgent : ""));
  }
}
