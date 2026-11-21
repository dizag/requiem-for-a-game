// src/app/lobby/view.js — the lobby's only DOM code (task 6). The markup is
// in index.html's <template> elements (lobbyPanelTpl, one per row shape,
// lobbyActTpl for a button); this clones them and fills text, attributes
// and classes from the model's plain data. A click finds the closest
// [data-x] and calls cmd[x]({code, mode}); typing in the nick field calls
// cmd.nick({value}). Only the list is repainted on a refresh, so the nick
// field keeps its caret.

// a row kind -> the template it is cloned from
const TPL = {
  error: "lobbyErrTpl", maze: "lobbyPickTpl", solo: "lobbyPickTpl", myRoom: "lobbyPickTpl",
  room: "lobbyRoomTpl", owned: "lobbyRoomTpl", stalled: "lobbyDeadTpl",
};

function setText(el, sel, text){ el.querySelector(sel).textContent = text; }

function createView(root, cmd){
  const doc = root.ownerDocument;
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);

  function button(a){
    const b = clone("lobbyActTpl");
    b.classList.toggle("alt", !!a.alt);
    b.setAttribute("data-x", a.x);
    if (a.code != null) b.setAttribute("data-code", a.code);
    if (a.mode) b.setAttribute("data-mode", a.mode);
    b.textContent = a.text;
    return b;
  }
  // how each template is filled from a row
  const FILL = {
    lobbyErrTpl(el, row){ el.textContent = row.label; },
    lobbyPickTpl(el, row){
      el.setAttribute("data-x", row.actions[0].x);
      setText(el, ".label", row.label); setText(el, ".info", row.info);
    },
    lobbyRoomTpl(el, row){
      el.classList.toggle("mine", !!row.mine);
      setText(el, ".label", row.label); setText(el, ".info", row.info);
      el.querySelector(".acts").replaceChildren(...row.actions.map(button));
    },
    lobbyDeadTpl(el, row){ setText(el, ".label", row.label); setText(el, ".info", row.info); },
  };
  function rowEl(row){
    const id = TPL[row.kind];
    const el = clone(id);
    FILL[id](el, row);
    return el;
  }

  function drawList(rows){
    const el = root.querySelector(".list");
    if (el) el.replaceChildren(...rows.map(rowEl));
  }
  function draw(panel, rows){
    const p = clone("lobbyPanelTpl");
    setText(p, "h2", panel.title);
    const nick = p.querySelector("#lobbyNick");
    nick.placeholder = panel.hint;
    nick.value = panel.nick;
    setText(p, "[data-x=refresh]", panel.refresh);
    setText(p, "[data-x=close]", panel.close);
    root.replaceChildren(p);
    drawList(rows);
  }
  // the id changed (login, logout): only the title and the nick hint; the
  // nick field keeps its value and caret
  function drawTitle(panel){
    const h = root.querySelector("h2");
    if (h) h.textContent = panel.title;
    const nick = root.querySelector("#lobbyNick");
    if (nick) nick.placeholder = panel.hint;
  }

  function click(e){
    const b = e.target && e.target.closest ? e.target.closest("[data-x]") : null;
    if (!b) return;
    e.preventDefault();
    const x = b.getAttribute("data-x");
    if (Object.hasOwn(cmd, x)) cmd[x]({ code: b.getAttribute("data-code"), mode: b.getAttribute("data-mode") });
  }
  function input(e){
    if (e.target && e.target.id === "lobbyNick") cmd.nick({ value: e.target.value });
  }
  root.addEventListener("click", click);
  root.addEventListener("input", input);

  return {
    draw, drawList, drawTitle,
    show(){ root.classList.add("show"); },
    hide(){ root.classList.remove("show"); },
    dispose(){ root.removeEventListener("click", click); root.removeEventListener("input", input); },
  };
}

export { createView };
