// view.js — the sandbox page's only DOM code. The markup is in clans.html's
// <template>s; this clones them and fills [data-t] (a text key), [data-f] (a
// field); [data-need="clanX"] shows only when the player's rank may send
// clanX; a row's [data-x] buttons are kept only when the model's `can` says
// so. A click on [data-x] calls run(x, id of the nearest [data-id]).
import { t } from "../../lang/index.js";

const FEED_CLASS = { event: "event", no: "no" };

function texts(root){
  const all = (sel) => [...(root.matches && root.matches(sel) ? [root] : []), ...root.querySelectorAll(sel)];
  for (const el of all("[data-t]")) el.textContent = t(el.getAttribute("data-t"));
  for (const el of all("[data-t-placeholder]")) el.placeholder = t(el.getAttribute("data-t-placeholder"));
  for (const el of all("[data-t-label]")) el.setAttribute("aria-label", t(el.getAttribute("data-t-label")));
}

const field = (el, f) => el.querySelector('[data-f="' + f + '"]');
const setF = (el, f, text) => { field(el, f).textContent = text; };
const paint = (el, c) => el.style.setProperty("--c", c);
const clock = (at) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export function createView(doc, run){
  const $ = (id) => doc.getElementById(id);
  const input = (name) => doc.querySelector('[data-in="' + name + '"]');
  const clone = (id) => {
    const el = $(id).content.firstElementChild.cloneNode(true);
    texts(el);
    return el;
  };
  let filled = "";

  texts(doc.body);
  doc.title = t("clans.title");
  doc.addEventListener("click", (e) => {
    const b = e.target.closest("[data-x]");
    if (!b) return;
    e.preventDefault();
    const row = b.closest("[data-id]");
    run(b.getAttribute("data-x"), row ? row.getAttribute("data-id") : null);
  });
  input("say").addEventListener("keydown", (e) => {
    if (e.key === "Enter"){ e.preventDefault(); run("say", null); }
  });

  function options(sel, list){
    sel.replaceChildren(...list.map((o) => {
      const el = clone("clOptionTpl");
      el.value = o.value;
      el.textContent = o.label;
      el.selected = !!o.on;
      if (o.color) paint(el, o.color);
      return el;
    }));
  }

  function players(list, current){
    $("who").replaceChildren(...list.map((p) => {
      const el = clone("clPlayerTpl");
      el.setAttribute("data-id", p.id);
      el.setAttribute("aria-pressed", String(p.id === current));
      paint(field(el, "dot"), p.color);
      setF(el, "nick", p.nick);
      return el;
    }));
  }

  function invite(i){
    const el = clone("clInviteTpl");
    el.setAttribute("data-id", i.id);
    paint(field(el, "frame"), i.frame);
    setF(el, "tag", "[" + i.tag + "]");
    setF(el, "name", i.name);
    return el;
  }

  function member(m, frame){
    const el = clone("clMemberTpl");
    el.setAttribute("data-id", m.id);
    paint(field(el, "ring"), frame);
    paint(field(el, "dot"), m.color);
    setF(el, "nick", m.nick);
    setF(el, "role", t("clans.role." + m.role));
    for (const b of el.querySelectorAll("[data-x]")) if (!m.can[b.getAttribute("data-x")]) b.remove();
    return el;
  }

  // one clan in the list; the hidden [data-f="for"] names the clan inside
  // the button, so a screen reader hears "Ask to join [TAG]", not 4× the same
  function listed(c){
    const el = clone("clListTpl");
    el.setAttribute("data-id", c.id);
    paint(field(el, "frame"), c.frame);
    setF(el, "tag", "[" + c.tag + "]");
    setF(el, "name", c.name);
    setF(el, "size", c.max ? t("clans.size", { n: c.members, max: c.max }) : String(c.members));
    setF(el, "notice", c.notice);
    setF(el, "for", " [" + c.tag + "]");
    if (c.applied) field(el, "apply").remove(); // [data-need] would show it again
    field(el, "applied").hidden = !c.applied;
    return el;
  }

  function applicant(a){
    const el = clone("clApplyTpl");
    el.setAttribute("data-id", a.id);
    paint(field(el, "dot"), a.color);
    setF(el, "nick", a.who);
    for (const f of el.querySelectorAll('[data-f="for"]')) f.textContent = " " + a.who;
    return el;
  }

  function ask(a){
    const el = clone("clAskTpl");
    el.setAttribute("data-id", a.id);
    setF(el, "line", t("clans.askLine", { who: a.who, n: a.n }));
    return el;
  }

  function line(l){
    const el = clone("clLineTpl");
    setF(el, "at", clock(l.at));
    setF(el, "nick", l.nick);
    paint(field(el, "nick"), l.color);
    setF(el, "text", l.text);
    return el;
  }

  function feedItem(f){
    const el = clone("clFeedTpl");
    el.classList.add(FEED_CLASS[f.kind]);
    el.textContent = t(f.key, f.args);
    return el;
  }

  // the details form follows the clan, but is not refilled while unchanged
  function fillEdit(who, c){
    const now = JSON.stringify([who, c.name, c.tag, c.notice, c.frame]);
    if (now === filled) return;
    filled = now;
    input("editName").value = c.name;
    input("editTag").value = c.tag;
    input("editNotice").value = c.notice;
    options(input("editFrame"), c.frames.map((f) => ({ ...f, color: f.value })));
  }

  function clan(c, who){
    paint($("clanBox"), c.frame);
    setF($("clanBox"), "tag", "[" + c.tag + "]");
    setF($("clanBox"), "name", c.name);
    setF($("clanBox"), "notice", c.notice);
    setF($("clanBox"), "vault", t("clans.vault", { n: c.vault }));
    $("members").replaceChildren(...c.members.map((m) => member(m, c.frame)));
    $("asks").replaceChildren(...c.asks.map(ask));
    $("applies").replaceChildren(...c.applies.map(applicant));
    $("pending").textContent = c.pending.length ? t("clans.pending", { list: c.pending.join(", ") }) : "";
    const pick = input("inviteWho");
    const was = pick.value;
    options(pick, c.others.map((o) => ({ ...o, on: o.value === was })));
    fillEdit(who, c);
  }

  function render(s, who, list){
    players(list, who);
    $("purse").textContent = t("clans.wallet", { n: s.wallet });
    $("noClan").hidden = !!s.clan;
    $("clanBox").hidden = !s.clan;
    $("chatBox").hidden = !s.clan;
    $("invites").replaceChildren(...s.invites.map(invite));
    $("noInvites").hidden = s.invites.length > 0;
    $("list").replaceChildren(...s.list.map(listed));
    $("noList").hidden = s.list.length > 0;
    if (s.clan) clan(s.clan, who);
    for (const el of doc.querySelectorAll("[data-need]")) el.hidden = !s.allowed.has(el.getAttribute("data-need"));
    $("asksBox").hidden = !s.clan || !s.clan.asks.length;
    $("appliesBox").hidden = !s.clan || !s.clan.applies.length || !s.allowed.has("clanApplyOk");
    const log = $("lines");
    const atEnd = log.scrollTop + log.clientHeight >= log.scrollHeight - 4;
    log.replaceChildren(...s.lines.map(line));
    if (atEnd) log.scrollTop = log.scrollHeight;
    $("feed").replaceChildren(...s.feed.map(feedItem));
  }

  return {
    render,
    read: (name) => input(name).value,
    clear: (name) => { input(name).value = ""; },
    fakeFeeHint: (n) => { $("feeHint").textContent = t("clans.fakeFeeHint", { n }); },
  };
}
