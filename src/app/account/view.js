// src/app/account/view.js — the account panel's only DOM code
// (containers-login Task 11). The markup is in index.html's templates
// (accountPanelTpl: the one small button; accountFormTpl: Google, email,
// password; accountProfileTpl: the record and LOG OUT; accountNoticeTpl:
// confirm your email / playing elsewhere). This clones the one viewOf(S)
// names and fills it: [data-t] / [data-t-placeholder] = a lang key, a
// [data-x] button not in v.buttons is hidden, .account-text / .account-note
// = the lines, li[data-stat] = one stat of the record. A click on [data-x]
// calls cmd.run(x, args); login / signup read the two fields and empty the
// password field at once (the password is never kept here).
import { t } from "../../lang/index.js";
import { viewOf } from "./model.js";

// a button -> what the run(x, args) call carries from the form
const ARGS = {
  google: () => ({ google: true }),
  login: (el) => creds(el),
  signup: (el) => creds(el),
  reset: (el) => ({ email: field(el, "email") }),
};
function field(el, name){
  const f = el.querySelector(`input[name="${name}"]`);
  return f ? f.value : "";
}
function creds(el){
  const out = { email: field(el, "email"), pass: field(el, "pass") };
  const p = el.querySelector('input[name="pass"]');
  if (p) p.value = "";
  return out;
}
// a redraw (a notice after a failed login) keeps the typed email
function keepEmail(from, to){
  const a = from && from.querySelector('input[name="email"]');
  const b = to && to.querySelector('input[name="email"]');
  if (a && b) b.value = a.value;
}
function setLine(el, sel, key){
  const n = el.querySelector(sel);
  if (!n) return;
  n.textContent = key ? t(key) : "";
  n.hidden = !key;
}

export function createAccountView({ doc, model, cmd }){
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);
  let el = null;           // the panel now (null: nothing shown)
  let parent = null;       // where it is mounted (the lobby's panel)

  function fill(v){
    const n = clone(v.tpl);
    for (const x of n.querySelectorAll("[data-t]")) x.textContent = t(x.getAttribute("data-t"));
    for (const x of n.querySelectorAll("[data-t-placeholder]")) x.placeholder = t(x.getAttribute("data-t-placeholder"));
    for (const b of n.querySelectorAll("[data-x]")) b.hidden = !v.buttons.includes(b.getAttribute("data-x"));
    setLine(n, ".account-text", v.text);
    setLine(n, ".account-note", v.notice);
    const list = n.querySelector(".account-stats");
    if (list){
      const byKey = new Map((v.stats || []).map((s) => [s.key, s.n]));
      for (const li of list.querySelectorAll("li[data-stat]")){
        const key = "account.stat." + li.getAttribute("data-stat");
        li.textContent = t(key, { n: byKey.get(key) | 0 });
      }
      list.hidden = !v.stats;
    }
    n.addEventListener("click", click);
    return n;
  }
  function click(e){
    const b = e.target && e.target.closest ? e.target.closest("[data-x]") : null;
    if (!b || !el || !el.contains(b)) return;
    e.preventDefault();
    e.stopPropagation();          // the lobby's own [data-x] table never sees it
    const x = b.getAttribute("data-x");
    cmd.run(x, Object.hasOwn(ARGS, x) ? ARGS[x](el) : undefined);
  }
  function render(){
    if (!parent) return;
    const v = viewOf(model.get());
    const next = v ? fill(v) : null;
    keepEmail(el, next);
    if (el && next) el.replaceWith(next);
    else if (el) el.remove();
    else if (next) parent.append(next);
    el = next;
  }
  model.subscribe(render);

  return {
    /** Show the panel at the end of `host` (the lobby redraws its panel on open). */
    mount(host){
      if (el) el.remove();
      el = null; parent = host || null;
      render();
    },
  };
}
