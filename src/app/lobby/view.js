// src/app/lobby/view.js — the lobby's only DOM code (task 6). The markup is
// in index.html's <template> elements (lobbyPanelTpl, then one per row
// shape); this clones them and fills text and attributes from the model's plain
// data. A click finds the closest [data-x] and calls cmd[x](); typing in the
// nick field calls cmd.nick({value}); a finished edit (change) calls
// cmd.saveNick({value}). Only the list is repainted on a relay update, so
// the nick field keeps its caret; showNick(n) (the relay's nick) never
// overwrites a field the player is typing in.

// a row kind -> the template it is cloned from
const TPL = { error: "lobbyErrTpl", maze: "lobbyPickTpl", wait: "lobbyWaitTpl" };

function setText(el, sel, text){ el.querySelector(sel).textContent = text; }

function createView(root, cmd){
  const doc = root.ownerDocument;
  const clone = (id) => doc.getElementById(id).content.firstElementChild.cloneNode(true);

  // how each template is filled from a row
  const FILL = {
    lobbyErrTpl(el, row){ el.textContent = row.label; },
    lobbyPickTpl(el, row){
      el.setAttribute("data-x", row.actions[0].x);
      setText(el, ".label", row.label); setText(el, ".info", row.info);
    },
    lobbyWaitTpl(el, row){ setText(el, ".label", row.label); setText(el, ".info", row.info); },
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
  // the numbers under PLAY: {label, value, level?} per cell of the <dl>
  function statEl({ label, value, level = "" }){
    const el = clone("lobbyStatTpl");
    setText(el, "dt", label); setText(el, "dd", value);
    el.querySelector("dd").dataset.level = level;
    return el;
  }
  function drawStats(rows){
    const el = root.querySelector(".stats");
    if (el) el.replaceChildren(...rows.map(statEl));
  }
  function draw(panel, rows){
    const p = clone("lobbyPanelTpl");
    setText(p, "h2", panel.title);
    const nick = p.querySelector("#lobbyNick");
    nick.placeholder = panel.hint;
    nick.value = panel.nick;
    // only the panel is the lobby's: the page's poster stays behind it
    const old = root.querySelector(".panel");
    if (old) old.replaceWith(p); else root.append(p);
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
    if (Object.hasOwn(cmd, x)) cmd[x]();
  }
  function input(e){
    if (e.target && e.target.id === "lobbyNick") cmd.nick({ value: e.target.value });
  }
  function change(e){
    if (e.target && e.target.id === "lobbyNick") cmd.saveNick({ value: e.target.value });
  }
  function showNick(n){
    const nick = root.querySelector("#lobbyNick");
    if (nick && doc.activeElement !== nick) nick.value = n;
  }
  root.addEventListener("click", click);
  root.addEventListener("input", input);
  root.addEventListener("change", change);

  return {
    draw, drawList, drawStats, drawTitle, showNick,
    show(){ root.classList.add("show"); },
    hide(){ root.classList.remove("show"); },
    dispose(){
      root.removeEventListener("click", click); root.removeEventListener("input", input);
      root.removeEventListener("change", change);
    },
  };
}

export { createView };
