// src/app/lobby.js — the rooms list, the one menu there is (B0 T14), from
// the old pac-rooms.js. A page without ?room= opens on it; the end of a
// round and a dead net come back to it. The list refreshes every 2 s while
// open (never cached); only the list part is repainted, so the nick field
// keeps its caret. The nick maps a display name onto the tab's ID, in
// memory only.
//
// Rows (top to bottom): MY MAZE (the tab's private conquest maze), SOLO
// (classic, offline — added on the new page), MY ROOM (open a private
// classic room, or the one this tab opened), then every other room. A room
// reads "live" (the relay runs it) or "open" (not started yet); its actions
// are JOIN (the first free seat, the relay decides) and WATCH. A room the
// relay marks join===false is stalled: no entry. The words come from the
// text port (t); everything from the wire is escaped (esc) before it goes in.
//
// Siege Task 19 (spec §7.3): the conquered mazes the relay lists ({code,
// kind:"owned", owner, attackers}) get their own row: code · owner label,
// UNDER ATTACK (n) or CONQUERED, and ATTACK (a plain join: the relay seats
// an attacker). A maze this tab owns (setMine: the codes the relay said
// are mine) offers ENTER (my MY MAZE code: MY MAZE itself; another maze I
// took: a plain join, the relay gives the owner its seat back) and WATCH
// (the commander from outside). MY MAZE opens the home code the relay
// gave (a new one after a loss; setMine's home).
import { t } from "../lang/index.js";

function esc(s){ return String(s).replace(/[<>&"]/g, "·"); }

/**
 * What a /rooms row offers (pac-rooms.js roomRows): a room the relay marks
 * join===false is stalled (no entry). JOIN = the first free seat: an open
 * room with players < N, a live room only with a hole (a plain join on a
 * live room without one answers "full"). WATCH only on a live room: the
 * relay seats a watch request on a room that has not started.
 * @param {{state:string, players:number, N:number, join?:boolean, holes?:number[]}} r
 * @returns {{word:"live"|"open", join:boolean, watch:boolean, stalled:boolean, full:boolean}}
 */
function rowActions(r){
  const live = r.state === "тече";
  const word = live ? "live" : "open";
  if (r.join === false) return { word, join: false, watch: false, stalled: true, full: false };
  const join = live ? (r.holes && r.holes.length) > 0 : r.players < r.N;
  return { word, join, watch: live, stalled: false, full: !join && !live };
}

/**
 * An owned row (Task 19): what it reads and what it offers. x is the pick
 * kind the click sends (maze | join | watch); the texts are plain (the
 * caller escapes the wire's code and label).
 * @param {{code:string, owner?:string, attackers?:number}} r
 * @param {Set<string>} mine   the codes this tab owns
 * @param {string} home        this tab's MY MAZE code
 * @returns {{label:string, info:string, acts:Array<{x:string, text:string, alt:boolean}>}}
 */
function ownedRow(r, mine, home){
  const n = r.attackers | 0;
  const label = String(r.code) + (r.owner ? " · " + r.owner : "");
  const info = n > 0 ? t("lobby.underAttack", { n }) : t("lobby.conquered");
  const acts = mine && mine.has(r.code)
    ? [{ x: r.code === home ? "maze" : "join", text: t("lobby.enter"), alt: false },
       { x: "watch", text: t("lobby.watch"), alt: true }]
    : [{ x: "join", text: t("lobby.attack"), alt: false }];
  return { label, info, acts };
}

function createLobby(o){
  const root = o.root, shell = o.shell, onPick = o.onPick;
  const fetchFn = o.fetch;
  const S = { open: false, timer: 0, data: [], err: "", mine: "", refused: "", refusedArgs: null, owned: false,
              mineSet: new Set(), home: "" };

  function actions(r){
    const a = rowActions(r);
    let h = "";
    if (a.join) h += '<button data-x="join" data-code="' + esc(r.code) + '">' + t("lobby.join") + '</button>';
    if (a.watch) h += '<button class="alt" data-x="watch" data-code="' + esc(r.code) + '">' + t("lobby.watch") + '</button>';
    return h;
  }
  function roomRow(r, label){
    const a = rowActions(r);
    const info = r.players + "/" + r.N + " · " + (a.word === "live" ? t("lobby.live") : t("lobby.open")) +
      (a.full ? " · " + t("lobby.full") : "") +
      (a.watch && !a.join ? " · " + t("lobby.watchOnly") : "");
    if (a.stalled)
      return '<div class="row dead"><span>' + label + '</span><span>' + info +
        ' · ' + t("lobby.stalled") + '</span></div>';
    return '<div class="row"><span>' + label + '</span><span>' + info + '</span>' +
      '<span class="acts">' + actions(r) + '</span></div>';
  }
  function ownedHtml(r){
    const m = ownedRow(r, S.mineSet, S.home);
    return '<div class="row' + (S.mineSet.has(r.code) ? ' mine' : '') + '"><span>' + esc(m.label) +
      '</span><span>' + m.info + '</span><span class="acts">' +
      m.acts.map((a) => '<button' + (a.alt ? ' class="alt"' : '') + ' data-x="' + a.x +
        '" data-code="' + esc(r.code) + '" data-mode="conquest">' + a.text + '</button>').join("") + '</span></div>';
  }
  function listHtml(){
    let h = "";
    // a lang key (or a status line the net already translated: t() returns it)
    if (S.refused) h += '<div class="err">' + esc(t(S.refused, S.refusedArgs)) + '</div>';
    if (S.err) h += '<div class="err">' + esc(S.err) + '</div>';
    h += '<button class="row mine" data-x="maze"><span>' + t("lobby.myMaze") + '</span><span>' +
      (S.owned ? t("conquest.won") : t("lobby.myMazeSub")) + '</span></button>';
    h += '<button class="row mine" data-x="solo"><span>' + t("lobby.solo") + '</span><span>' +
      t("lobby.soloSub") + '</span></button>';
    const mine = S.mine && S.data.find((r) => r.code === S.mine);
    if (!S.mine)
      h += '<button class="row mine" data-x="create"><span>' + t("lobby.myRoomNew") + '</span>' +
        '<span>' + t("lobby.myRoomNewSub") + '</span></button>';
    else if (!mine || mine.join === false)
      h += '<button class="row mine" data-x="create"><span>' + t("lobby.myRoomDone") + '</span>' +
        '<span>' + t("lobby.myRoomDoneSub") + '</span></button>';
    else h += roomRow(mine, t("lobby.myRoom", { code: esc(mine.code) }));
    for (const r of S.data){
      if (r.code === S.mine) continue;
      if (r.kind === "owned"){ h += ownedHtml(r); continue; }
      h += roomRow(r, esc(r.name || r.code) + (r.hid ? " · #" + esc(r.hid) : ""));
    }
    return h;
  }
  function draw(){
    root.innerHTML = '<div class="panel">' +
      '<h2>' + t("lobby.title", { id: esc(shell.myId()) }) +
      (shell.myNick() ? " · " + esc(shell.myNick()) : "") + '</h2>' +
      '<div class="nickrow"><input id="lobbyNick" maxlength="20" placeholder="' +
      t("lobby.nickHint", { id: esc(shell.myId()) }) + '" value="' + esc(shell.myNick()) + '"></div>' +
      '<div class="list" id="roomList">' + listHtml() + '</div>' +
      '<div class="bar"><button data-x="refresh">' + t("lobby.refresh") + '</button>' +
      '<button class="alt" data-x="close">' + t("lobby.close") + '</button></div></div>';
  }
  function drawList(){
    const el = root.querySelector(".list");
    if (el) el.innerHTML = listHtml();
  }
  async function refresh(){
    if (!S.open) return;
    const l = await shell.fetchRooms(fetchFn);
    if (!S.open) return;
    S.err = l ? "" : t("lobby.noRooms");
    if (l) S.data = l;
    if (l && o.onRooms) try { o.onRooms(l); } catch (e){}
    drawList();
  }
  function open(){
    if (S.open) return;
    S.open = true;
    root.classList.add("show");
    draw();
    clearInterval(S.timer);
    S.timer = setInterval(refresh, 2000);
    refresh();
  }
  function close(){
    S.open = false;
    clearInterval(S.timer); S.timer = 0;
    root.classList.remove("show");
  }
  function click(e){
    const b = e.target && e.target.closest ? e.target.closest("[data-x]") : null;
    if (!b) return;
    e.preventDefault();
    const x = b.getAttribute("data-x");
    if (x === "refresh") refresh();
    else if (x === "close") close();
    else if (x === "maze"){ close(); onPick({ kind: "maze" }); }
    else if (x === "solo"){ close(); onPick({ kind: "solo" }); }
    else if (x === "create"){
      const code = shell.createCode(S.data);
      S.mine = code.split("@")[0];
      close(); onPick({ kind: "create", code });
    } else if (x === "join" || x === "watch"){
      const code = b.getAttribute("data-code");
      // an owned maze is a conquest room: its entry says so (relay-net
      // otherwise dies on DIFFERENT RULES); a plain room's pick is as before
      const mode = b.getAttribute("data-mode");
      if (code){ close(); onPick(mode ? { kind: x, code, mode } : { kind: x, code }); }
    }
  }
  function input(e){
    if (e.target && e.target.id === "lobbyNick") shell.setNick(e.target.value);
  }
  root.addEventListener("click", click);
  root.addEventListener("input", input);

  return {
    open, close, refresh,
    isOpen: () => S.open,
    setRefused(key, args){ S.refused = key || ""; S.refusedArgs = args; if (S.open) drawList(); },
    setOwned(v){ S.owned = !!v; if (S.open) drawList(); },
    // Task 19: the codes this tab owns and its MY MAZE code
    setMine(set, home){ S.mineSet = new Set(set || []); S.home = home || ""; if (S.open) drawList(); },
    dispose(){ close(); root.removeEventListener("click", click); root.removeEventListener("input", input); },
  };
}

export { createLobby, rowActions, ownedRow };
