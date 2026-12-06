// src/app/toast/toast.js — a see-through line over the game that fades by
// itself and takes no clicks (owner 2026-12-06: "Maze conquered" must not
// stop the play). The markup is index.html's <template id="tpl-toast">; the
// fade is CSS (.toast, its length from --toast-ms); the text is a lang key.
//   o.doc: the document; o.host: where the line goes; o.ms: how long it
//   stays (config: conquest.wonNotice); o.timers: {after(ms, f) -> stop};
//   o.text(key, args): the lang lookup (t unless a test gives its own)
import { t } from "../../lang/index.js";

const TPL = "tpl-toast";

export class Toast {
  #doc; #host; #ms; #timers; #text; #stop = null;

  constructor({ doc, host, ms, timers, text = t }){
    this.#doc = doc; this.#host = host; this.#ms = ms; this.#timers = timers; this.#text = text;
  }

  // one line at a time: a new one replaces the old and starts its time anew
  show(key, args){
    const el = this.#doc.getElementById(TPL).content.firstElementChild.cloneNode(true);
    el.textContent = this.#text(key, args);
    el.style.setProperty("--toast-ms", this.#ms + "ms");
    this.hide();
    this.#host.replaceChildren(el);
    this.#stop = this.#timers.after(this.#ms, () => { this.#stop = null; this.hide(); });
  }

  hide(){
    if (this.#stop){ this.#stop(); this.#stop = null; }
    this.#host.replaceChildren();
  }
}
