// src/app/eventlog/view.js — the event log's only DOM code: a see-through
// console in the bottom-left corner of the maze (owner 2026-12-08, "like
// Counter-Strike"). The markup is index.html's <template id="tpl-evlog-line">;
// the look and the fade are CSS (.evlog, .evlog-line.fading, --evlog-fade).
// Owner 2026-12-09: the console is as tall as its lines, at most as tall as
// before (CSS max-height); past that it scrolls, each draw at the newest.
// Text is written with textContent only, from lang keys (t).
//   host: the console's element (#eventLog); o.fadeMs: the fade's length;
//   o.text(key, args): the lang lookup (t unless a test gives its own).
import { t } from "../../lang/index.js";

const TPL = "tpl-evlog-line";
const two = (n) => String(n).padStart(2, "0");

/** owner 2026-12-08 ("like Counter-Strike: time: text"): a line's clock time, HH:MM:SS local */
export function clockOf(ms){
  const d = new Date(ms);
  return two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds());
}

export function createEventLogView(host, { fadeMs = 0, text = t } = {}){
  const doc = host.ownerDocument;
  const tpl = doc.getElementById(TPL).content.firstElementChild;
  host.style.setProperty("--evlog-fade", fadeMs + "ms");
  host.hidden = true;
  return {
    /** lines: [{id, key, args, at, fading}], oldest first; each shows "HH:MM:SS text" */
    render(lines){
      const els = lines.map((l) => {
        const el = tpl.cloneNode(true);
        el.querySelector("[data-time]").textContent = clockOf(l.at);
        el.querySelector("[data-text]").textContent = text(l.key, l.args || undefined);
        el.dataset.id = String(l.id);
        el.classList.toggle("fading", !!l.fading);
        return el;
      });
      host.replaceChildren(...els);
      host.hidden = lines.length === 0;
      host.scrollTop = host.scrollHeight;   // past the CSS cap it scrolls: show the newest line
    },
    /** how much of the maze's box the log covers from its bottom (0..1; 0: no lines shown):
     *  the maze's bottom hints are drawn above it (owner 2026-12-12: they overlapped) */
    cover(){
      const box = host.offsetParent;
      return host.hidden || !box || !box.clientHeight ? 0 : host.offsetHeight / box.clientHeight;
    },
  };
}
