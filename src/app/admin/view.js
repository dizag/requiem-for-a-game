// src/app/admin/view.js — admin page Task 5: the admin page's only DOM
// code. The markup is in admin.html's <template>s; this clones them and
// fills [data-t] (a text key, through t), [data-t-placeholder] and
// [data-f] (a field from the model's rows). A click on the login's
// [data-act="google"] button calls cmd.login(); a click on [data-x] calls
// cmd[x](). The view never sees a credential.
// The maps section (Task 6): one admMapTpl card per map, its canvas drawn
// by the card's paint(canvas) (the controller's whole-map renderer), and
// the legend's [data-swatch] swatches painted with the theme colour the
// path names (colourOf: the controller's assets lookup).
// The rooms section (Task 7): one admRoomTpl row per room (model.js
// roomRow); a watchable row keeps its [data-x="watch"] and carries the
// room code, so a click calls cmd.watch({code}); the others lose it. The
// watch area (#watch) shows the watched room's title, the net's status
// line and its canvas (the controller draws on watchCanvas()).
import { t } from "../../lang/index.js";
import { texts } from "./texts.js";

// a refusal's why -> its text (an unknown why reads as no connection)
const WHY = {
  off:    () => t("admin.why.off"),
  bad:    () => t("admin.why.bad"),
  wait:   () => t("admin.why.wait"),
  busy:   () => t("admin.why.busy"),
  net:    () => t("admin.why.net"),
  closed: () => t("admin.why.closed"),
  down:   () => t("admin.why.down"),
  popup:  () => t("admin.why.popup"),
  signin: () => t("admin.why.signin"),
};

const field = (el, f) => el.querySelector('[data-f="' + f + '"]');
const setF = (el, f, text) => { field(el, f).textContent = text; };

// paint each map card (els[i] shows cards[i]) once the cards are in the
// page: a canvas still in the template's inert document draws no text (the
// hero labels). A card whose paint throws is blanked and says why; the
// others still paint.
function paintCards(els, cards){
  els.forEach((el, i) => {
    const c = cards[i];
    if (!c.paint) return;
    const cv = el.querySelector("canvas");
    try { c.paint(cv); }
    catch (e){
      cv.hidden = true;
      setF(el, "why", t("admin.maps.paintFailed", { why: e && e.message }));
    }
  });
}

// a confirm kind -> its three text keys (the relay's stop buttons by their kind)
const CONFIRM_KEYS = Object.freeze({
  stop: { ask: "admin.players.confirm.ask", detail: "admin.players.confirm.detail", yes: "admin.players.confirm.yes" },
});
const confirmKeys = (kind) => (Object.hasOwn(CONFIRM_KEYS, kind) ? CONFIRM_KEYS[kind]
  : { ask: "admin.power.ask." + kind, detail: "admin.power.detail." + kind, yes: "admin.power.yes." + kind });

function createView(doc, cmd){
  const $ = (id) => doc.getElementById(id);
  const clone = (id) => {
    const el = $(id).content.firstElementChild.cloneNode(true);
    texts(el);
    return el;
  };
  const amount = (value, unit) => t("admin.numbers.amount", { value, unit });

  function numberRow(r){
    const el = clone("admNumberTpl");
    setF(el, "name", r.name);
    setF(el, "path", r.path);
    setF(el, "value", amount(r.value, r.ownerUnit));
    // owner 2026-12-13: the edit box (owner's units); off when the relay
    // does not take edits or the number is read outside the maze
    const box = field(el, "edit");
    box.setAttribute("data-name", r.name);
    box.setAttribute("aria-label", r.name);
    box.disabled = !r.editable;
    box.placeholder = String(r.value);
    box.value = r.saved === null ? "" : String(r.saved);
    setF(el, "saved", r.mark ? t(r.mark) : "");
    setF(el, "internal", amount(r.def, r.unit));
    setF(el, "range", t("admin.numbers.between", { min: r.min, max: r.max, unit: r.unit }));
    setF(el, "note", r.note);
    return el;
  }
  function groupEl(g){
    const el = clone("admGroupTpl");
    setF(el, "group", g.group);
    field(el, "rows").replaceChildren(...g.rows.map(numberRow));
    return el;
  }
  // owner 2026-12-13: the edit box (off when the relay does not take edits)
  // and the bounds; a value the admin saved says so
  function relayRow(r){
    const el = clone("admRelayTpl");
    setF(el, "label", t(r.key));
    setF(el, "value", amount(r.value, r.unit) + (r.saved ? " " + t("admin.relay.saved") : ""));
    const box = field(el, "edit");
    box.setAttribute("data-field", r.field);
    box.setAttribute("aria-label", t(r.key));
    box.disabled = !r.on;
    box.placeholder = String(r.value);
    if (r.bounds){ box.min = String(r.bounds[0]); box.max = String(r.bounds[1]); }
    setF(el, "range", r.bounds ? t("admin.numbers.between", { min: r.bounds[0], max: r.bounds[1], unit: r.unit }) : "");
    return el;
  }

  function factRow(r){
    const el = clone("admFactTpl");
    setF(el, "label", t(r.key));
    setF(el, "value", String(r.value));
    return el;
  }
  // card: {name, file, aliases, isDefault, rows, why, paint(canvas)};
  // rows = factRows (none when the map did not load or build), why = its text
  function mapCard(c){
    const el = clone("admMapTpl");
    setF(el, "name", c.name);
    field(el, "default").hidden = !c.isDefault;
    setF(el, "file", t("admin.maps.file", { file: c.file }));
    setF(el, "aliases", c.aliases.length ? t("admin.maps.aliases", { list: c.aliases.join(", ") })
                                         : t("admin.maps.noAliases"));
    setF(el, "why", c.why || "");
    field(el, "facts").replaceChildren(...(c.rows || []).map(factRow));
    el.querySelector("canvas").hidden = !c.paint;
    return el;
  }


  // row: model.js roomRow
  function roomEl(r){
    const el = clone("admRoomTpl");
    for (const f of ["code", "map", "kind", "mode", "players", "state", "note"]) setF(el, f, r[f]);
    el.classList.toggle("can", r.watchable && !r.watching);
    el.classList.toggle("on", r.watching);
    el.classList.toggle("off", !r.watchable);
    if (r.watchable && !r.watching) el.setAttribute("data-code", r.code);
    else el.removeAttribute("data-x");
    return el;
  }

  function loginClick(e){
    const b = e.target && e.target.closest ? e.target.closest('[data-act="google"]') : null;
    if (b) cmd.login();
  }
  function click(e){
    const b = e.target && e.target.closest ? e.target.closest("[data-x]") : null;
    if (!b) return;
    const x = b.getAttribute("data-x");
    if (Object.hasOwn(cmd, x)) cmd[x]({ code: b.getAttribute("data-code") || "" });
  }
  const login = $("login"), main = $("main");
  login.addEventListener("click", loginClick);
  main.addEventListener("click", click);
  texts(doc.body);

  return {
    // the login screen; why = a refusal key's tail (admin.why.<why>) or ""
    showLogin(why){
      const f = clone("admLoginTpl");
      setF(f, "why", why ? (Object.hasOwn(WHY, why) ? WHY[why] : WHY.net)() : "");
      login.replaceChildren(f);
      main.hidden = true;
      login.hidden = false;
      f.querySelector('[data-act="google"]').focus();
    },
    // the login is in flight: the button says so and waits
    busy(){
      const b = login.querySelector("button");
      if (b){ b.disabled = true; b.textContent = t("admin.login.checking"); }
    },
    // tickMs: one tick in ms, for the numbers' legend; listMs: how often
    // the relay pushes the room list, for the rooms' legend
    showMain(groups, relay, { tickMs, listMs } = {}){
      const leg = $("numbers").querySelector('[data-t="admin.numbers.legend"]');
      leg.textContent = t("admin.numbers.legend", { tickMs });
      $("rooms").querySelector('[data-t="admin.rooms.legend"]').textContent = t("admin.rooms.legend", { listMs });
      field($("numbers"), "groups").replaceChildren(...groups.map(groupEl));
      field($("relay"), "rows").replaceChildren(...relay.map(relayRow));
      login.replaceChildren();
      login.hidden = true;
      main.hidden = false;
    },
    // the maps are on their way
    mapsLoading(){ field($("maps"), "cards").replaceChildren(clone("admMapsLoadingTpl")); },
    // the map cards (in the order given) and the legend's swatches
    maps(cards, colourOf){
      for (const sw of $("maps").querySelectorAll("[data-swatch]"))
        sw.style.setProperty("--c", colourOf(sw.getAttribute("data-swatch")));
      const els = cards.map(mapCard);
      field($("maps"), "cards").replaceChildren(...els);
      paintCards(els, cards);
    },
    // the rooms list (model.js roomRow rows), on every push of the relay
    rooms(rows){
      setF($("rooms"), "count", t("admin.rooms.count", { n: rows.length }));
      $("roomList").replaceChildren(...(rows.length ? rows.map(roomEl) : [clone("admNoRoomsTpl")]));
    },
    // owner 2026-12-13: the game numbers again (after a save) and their boxes as typed: [{name, text}]
    numbers(groups){ field($("numbers"), "groups").replaceChildren(...groups.map(groupEl)); },
    gameBoxes(){
      return [...$("numbers").querySelectorAll("input[data-name]")].map((b) => ({ name: b.getAttribute("data-name"), text: b.value }));
    },
    // the game numbers' line (a text key, "" = none); on = the relay takes edits
    gameNote(key, params, on = true){
      setF($("numbers"), "note", key ? t(key, params) : "");
      for (const b of $("numbers").querySelectorAll("button")) b.disabled = !on;
    },
    // owner 2026-12-13: the relay numbers' boxes as typed: [{field, text}]
    numsBoxes(){
      return [...$("relay").querySelectorAll("input[data-field]")].map((b) => ({ field: b.getAttribute("data-field"), text: b.value }));
    },
    // the relay section's line (a text key and its values, "" = none); on =
    // the relay takes edits (else its buttons wait)
    relayNote(key, params, on = true){
      setF($("relay"), "note", key ? t(key, params) : "");
      for (const b of $("relay").querySelectorAll("button")) b.disabled = !on;
    },
    // the add-squares form: the forms to pick from and the most per press
    growInit({ forms, max }){
      const sel = field($("world"), "form");
      sel.replaceChildren(...forms.map((name) => { const o = clone("admFormTpl"); o.value = name; o.textContent = name; return o; }));
      const n = field($("world"), "n");
      n.max = String(max);
      for (const el of $("world").querySelectorAll(".grow input, .grow select, .grow button")) el.disabled = !forms.length;
    },
    growInput(){ return { n: Number(field($("world"), "n").value), form: field($("world"), "form").value }; },
    growNote(key, params){ setF($("world"), "growNote", key ? t(key, params) : ""); },
    // owner 2026-12-13: the stop buttons' confirm dialog; kind = restart | wipe | nums | reset
    // | stop (players-admin T11: a player's stop; params = {who, scope, length} texts)
    confirm(kind, params){
      const d = $("admConfirm");
      const k = confirmKeys(kind);
      setF(d, "ask", t(k.ask, params));
      setF(d, "detail", t(k.detail, params));
      setF(d, "yes", t(k.yes, params));
      if (!d.open) d.showModal();
    },
    confirmClose(){ const d = $("admConfirm"); if (d.open) d.close(); },
    // the power section's line: a text key and its values ("" = none); off = the buttons wait
    powerNote(key, params, off){
      setF($("power"), "note", key ? t(key, params) : "");
      for (const b of $("power").querySelectorAll("button")) b.disabled = !!off;
    },
    // the canvas the watched room is drawn on
    watchCanvas(){ return $("watchCv"); },
    // a watch starts: its title (code, map) and the area shown; the note
    // of the last ended watch goes
    watching(code, map){
      const w = $("watch");
      setF(w, "title", t("admin.watch.title", { code, map: map || t("admin.rooms.mapDefault") }));
      setF(w, "status", t("admin.watch.connecting", { code }));
      setF($("rooms"), "ended", "");
      w.hidden = false;
    },
    // the net's status line (already a text), while watching
    watchStatus(text){
      const el = field($("watch"), "status");
      if (el.textContent !== text) el.textContent = text;
    },
    // the watch ended: the area hides; note = the text key of why ("" = none),
    // params = its values
    watchEnded(note, params){
      $("watch").hidden = true;
      setF($("rooms"), "ended", note ? t(note, params) : "");
    },
  };
}

export { createView, paintCards };
