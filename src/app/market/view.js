// src/app/market/view.js — Market T8: the market page's only DOM code. The
// markup is index.html's: the host #market (a full-screen layer) and the
// templates tpl-market (the page: [data-market-points] / [data-market-fee]
// in a live status line, [data-market-err] the refusal alert, the give
// fieldset [data-market-pack], the wares list [data-market-wares], the
// exits list [data-market-exits], the home button), tpl-market-give (one
// radio per pack type), tpl-market-ware (a ware row: name, cost, SWAP, the
// reason it is off, [data-market-deal] what one press gives and takes —
// final fix M3), tpl-market-exit (a side's row) and tpl-market-go (an
// exit button). This clones them and fills text from the model's lang keys;
// [data-t] = a key filled with t(), [data-market-x] = a command.
// A disabled button names its reason (aria-describedby -> the row's
// [data-market-why]); a repaint keeps focus on the same control
// ([data-market-key]); the page takes focus on its heading when it opens.
// Esc does not close it: the exits and home are the only ways out. While it
// is up every other top-level layer of <body> is inert (fix round 1).
// Market part 2 T6: tpl-market's [data-market-at] slots take, once, the
// missions list (tpl-market-missions, a row each: tpl-market-mission), the
// sell box (tpl-market-sell) and the courier form (tpl-market-courier, its
// <select>s' options: tpl-market-option). The forms are cloned once and kept
// across repaints, so a field being typed in keeps its caret: a repaint
// sets a field's value only while it does not have focus. A {key, args}
// whose arg is itself a {key} (market.cargo's {name}) has it translated.
//   on: {give(type), swap(take), exit(side, how), home(), mission(id),
//        sell(), sellPrice(v), courier(), courierSet(part)}
import { t } from "../../lang/index.js";
import { setBusy } from "../wait/busy.js";

const isKey = (v) => v !== null && typeof v === "object" && typeof v.key === "string";
const argsOf = (a) => (a ? Object.fromEntries(Object.entries(a).map(([n, v]) => [n, isKey(v) ? text(v) : v])) : a);
function text(k){ return k ? t(k.key, argsOf(k.args)) : ""; }
// a number field's text -> a number ("" is NaN: not a value)
const numOf = (v) => (String(v).trim() === "" ? NaN : Number(v));

function createMarketView(doc, on){
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);
  const fillT = (el) => {
    for (const n of [el, ...el.querySelectorAll("[data-t]")])
      if (n.getAttribute("data-t") !== null) n.textContent = t(n.getAttribute("data-t"));
    return el;
  };
  const part = (el, name) => el.querySelector("[" + name + "]");

  const host = doc.getElementById("market");
  const win = fillT(clone("tpl-market"));
  host.append(win);
  let shown = false;
  // T6: the missions list, the sell box and the courier form, in their slots
  const slot = (name, id) => { const el = fillT(clone(id)); win.querySelector('[data-market-at="' + name + '"]').append(el); return el; };
  const missionsPart = slot("missions", "tpl-market-missions");
  const sellForm = slot("sell", "tpl-market-sell");
  const courierForm = slot("courier", "tpl-market-courier");
  const field = (form, name) => form.querySelector('[data-market-in="' + name + '"]');

  // the page's commands, by their [data-market-x]
  const ACT = {
    swap: (b) => on.swap(b.getAttribute("data-take")),
    exit: (b) => on.exit(b.getAttribute("data-side"), b.getAttribute("data-how")),
    home: () => on.home(),
    mission: (b) => on.mission(b.getAttribute("data-id")),
  };
  // T6: a form's field, by its [data-market-in], into the model
  const IN = {
    sellPrice: (v) => on.sellPrice(numOf(v)),
    n:         (v) => on.courierSet({ n: numOf(v) }),
    reward:    (v) => on.courierSet({ reward: numOf(v) }),
    dest:      (v) => on.courierSet({ dest: v }),
    type:      (v) => on.courierSet({ type: v }),
  };
  const SUBMIT = { sell: () => on.sell(), courier: () => on.courier() };
  const fieldIn = (e) => {
    const f = e.target, name = f && f.getAttribute ? f.getAttribute("data-market-in") : null;
    if (name && Object.hasOwn(IN, name)) IN[name](f.value);
  };
  win.addEventListener("input", fieldIn);
  win.addEventListener("submit", (e) => {
    if (e.preventDefault) e.preventDefault();
    const form = e.target && e.target.closest ? e.target.closest("[data-market-form]") : null;
    const name = form && form.getAttribute("data-market-form");
    if (name && Object.hasOwn(SUBMIT, name)) SUBMIT[name]();
  });
  win.addEventListener("click", (e) => {
    const b = e.target && e.target.closest ? e.target.closest("[data-market-x]") : null;
    const x = b && b.getAttribute("data-market-x");
    if (x && Object.hasOwn(ACT, x) && !b.disabled) ACT[x](b);
  });
  win.addEventListener("change", (e) => {
    const r = e.target;
    if (r && r.getAttribute && r.getAttribute("data-market-x") === "give") on.give(r.getAttribute("value"));
    else fieldIn(e);
  });

  // a control that is off says why: its row's reason line (empty in the
  // template, the row is new each paint), linked by aria-describedby
  const LINK = {
    true:  (btn, why, line) => { line.textContent = why; btn.setAttribute("aria-describedby", line.id); },
    false: (btn) => btn.removeAttribute("aria-describedby"),
  };
  const reason = (btn, why, line) => LINK[!!btn.disabled](btn, why, line);

  function give(r){
    const el = fillT(clone("tpl-market-give"));
    const radio = part(el, "data-market-x");
    radio.setAttribute("value", r.type);
    radio.setAttribute("data-market-key", "give-" + r.type);
    radio.checked = r.given;
    part(el, "data-market-name").textContent = text(r.name);
    part(el, "data-market-count").textContent = t("market.count", { n: r.count });
    return el;
  }

  function ware(w, busy){
    const el = fillT(clone("tpl-market-ware"));
    part(el, "data-market-name").textContent = text(w.name);
    part(el, "data-market-cost").textContent = text(w.cost);
    part(el, "data-market-deal").textContent = text(w.deal);
    const b = part(el, "data-market-x");
    b.setAttribute("data-take", w.take);
    b.setAttribute("data-market-key", "swap-" + w.take);
    part(b, "data-market-for").textContent = " " + text(w.name);
    b.disabled = !w.can;
    setBusy(b, busy.includes(w.take));
    const why = part(el, "data-market-why");
    why.id = "market-why-" + w.take;
    reason(b, w.why ? t(w.why) : "", why);
    return el;
  }

  function goButton(ex, g, why){
    const b = clone("tpl-market-go");
    b.setAttribute("data-side", ex.side);
    b.setAttribute("data-how", g.how);
    b.setAttribute("data-market-key", "exit-" + ex.side + "-" + g.how);
    part(b, "data-market-go-t").textContent = t(g.key);
    part(b, "data-market-for").textContent = " " + text(ex.sideName);
    b.disabled = !g.can;
    reason(b, text(g.why), why);
    return b;
  }

  function exit(ex){
    const el = fillT(clone("tpl-market-exit"));
    part(el, "data-market-side").textContent = text(ex.sideName);
    part(el, "data-market-label").textContent = text(ex.label);
    const why = part(el, "data-market-why");
    why.id = "market-why-" + ex.side;
    part(el, "data-market-go").replaceChildren(...ex.buttons.map((g) => goButton(ex, g, why)));
    return el;
  }

  // T6: a mission row (a listing or a courier job)
  function mission(r, busy){
    const el = fillT(clone("tpl-market-mission"));
    part(el, "data-market-to").textContent = t(r.key, r.args);
    part(el, "data-market-cargo").textContent = text(r.cargo);
    part(el, "data-market-reward").textContent = text(r.reward);
    part(el, "data-market-left").textContent = text(r.left);
    part(el, "data-market-cost").textContent = text(r.cost);
    const b = part(el, "data-market-x");
    b.setAttribute("data-id", r.id);
    b.setAttribute("data-market-key", "mission-" + r.id);
    part(b, "data-market-act").textContent = text(r.button);
    part(b, "data-market-for").textContent = " " + t(r.key, r.args);
    b.disabled = !r.can;
    setBusy(b, busy.includes(r.id));
    const why = part(el, "data-market-why");
    why.id = "market-why-m-" + r.id;
    reason(b, r.why ? t(r.why) : "", why);
    return el;
  }

  // a field's value, only while nobody types in it
  const setValue = (f, v) => { if (doc.activeElement !== f) f.value = Number.isFinite(v) || typeof v === "string" ? String(v) : ""; };
  // a <select>'s options: rebuilt only when they change (an open list stays open)
  function options(sel, list){
    const sig = JSON.stringify(list.map((o) => [o.value, o.label]));
    if (sel.getAttribute("data-market-sig") !== sig){
      sel.replaceChildren(...list.map((o) => {
        const opt = clone("tpl-market-option");
        opt.setAttribute("value", o.value);
        opt.textContent = o.label;
        return opt;
      }));
      sel.setAttribute("data-market-sig", sig);
    }
    const on = list.find((o) => o.selected);
    sel.value = on ? on.value : "";
  }
  const submitOf = (form) => form.querySelector('[type="submit"]');

  function sellBox(sell, busy){
    sellForm.hidden = !sell.show;
    setValue(field(sellForm, "sellPrice"), sell.price);
    part(sellForm, "data-market-get").textContent = text(sell.get);
    const b = submitOf(sellForm);
    b.disabled = !sell.can;
    setBusy(b, busy.includes("sell"));
    reason(b, sell.why ? t(sell.why) : "", part(sellForm, "data-market-why"));
  }

  function courierBox(c, busy){
    part(courierForm, "data-market-nothing").hidden = !c.nothing;
    for (const f of courierForm.querySelectorAll("[data-market-fields]")) f.hidden = c.nothing;
    options(field(courierForm, "dest"), c.targets.map((o) => ({ value: o.value, label: text(o.text), selected: o.selected })));
    options(field(courierForm, "type"), c.types.map((o) => ({ value: o.value, label: text(o.name) + " " + t("market.count", { n: o.max }), selected: o.selected })));
    const n = field(courierForm, "n");
    setValue(n, c.n);
    n.setAttribute("max", String(c.type ? c.sendable[c.type] : 1));
    const reward = field(courierForm, "reward");
    setValue(reward, c.reward);
    reward.setAttribute("min", String(c.min));
    part(courierForm, "data-market-min").textContent = text(c.minLine);
    const b = submitOf(courierForm);
    b.disabled = !c.can;
    setBusy(b, busy.includes("courier"));
    reason(b, c.why ? t(c.why) : "", part(courierForm, "data-market-why"));
  }

  // the focused control's key, if focus is on the page
  const focusKey = () => {
    const a = doc.activeElement;
    return a && win.contains(a) && a.getAttribute ? a.getAttribute("data-market-key") : null;
  };
  const title = () => part(win, "data-market-title");
  function refocus(key, opening){
    const back = key ? win.querySelector('[data-market-key="' + key + '"]') : null;
    const to = back || (opening || key ? title() : null);
    if (to && to.focus) to.focus();
  }

  // fix round 1: while the page is up the rest of the page is inert (no
  // Tab into the HUD, no clicks on the alert bar or the mission window
  // above it); only the layers this view made inert are let go again
  let inerted = [];
  const others = () => [...doc.body.children].filter((el) => el !== host && el.tagName !== "TEMPLATE"
    && el.tagName !== "SCRIPT" && !el.hasAttribute("inert"));
  const INERT = {
    true:  () => { if (!inerted.length){ inerted = others(); for (const el of inerted) el.setAttribute("inert", ""); } },
    false: () => { for (const el of inerted) el.removeAttribute("inert"); inerted = []; },
  };

  function render(p){
    const key = focusKey();
    const opening = p.open && !shown;
    shown = p.open;
    host.hidden = !p.open;
    INERT[!!p.open]();
    if (!p.open) return;
    part(win, "data-market-points").textContent = text(p.points);
    part(win, "data-market-fee").textContent = text(p.fee);
    part(win, "data-market-pack").replaceChildren(...p.kit.map(give));
    part(win, "data-market-empty").hidden = p.kit.length > 0;
    part(win, "data-market-wares").replaceChildren(...p.wares.map((w) => ware(w, p.busy || [])));
    part(win, "data-market-exits").replaceChildren(...p.exits.map(exit));
    const missions = p.missions || [], mBusy = p.missionBusy || [];
    part(missionsPart, "data-market-missions").replaceChildren(...missions.map((r) => mission(r, mBusy)));
    part(missionsPart, "data-market-nomissions").hidden = missions.length > 0;
    sellBox(p.sell, mBusy);
    courierBox(p.courier, mBusy);
    const note = part(win, "data-market-notice");
    note.hidden = !p.notice;
    note.textContent = p.notice ? t(p.notice) : "";
    const err = part(win, "data-market-err");
    err.hidden = !p.refused;
    err.textContent = p.refused ? t(p.refused) : "";
    refocus(key, opening);
  }

  return { render };
}

export { createMarketView };
