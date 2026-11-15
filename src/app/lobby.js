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
// relay marks join===false is stalled: no entry.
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

function createLobby(o){
  const root = o.root, shell = o.shell, onPick = o.onPick;
  const fetchFn = o.fetch;
  const S = { open: false, timer: 0, data: [], err: "", mine: "", refused: "", owned: false };

  function actions(r){
    const a = rowActions(r);
    let h = "";
    if (a.join) h += '<button data-x="join" data-code="' + esc(r.code) + '">JOIN</button>';
    if (a.watch) h += '<button class="alt" data-x="watch" data-code="' + esc(r.code) + '">WATCH</button>';
    return h;
  }
  function roomRow(r, label){
    const a = rowActions(r);
    const info = r.players + "/" + r.N + " · " + a.word + (a.full ? " · full" : "") +
      (a.watch && !a.join ? " · watch only" : "");
    if (a.stalled)
      return '<div class="row dead"><span>' + label + '</span><span>' + info +
        ' · stalled — no entry</span></div>';
    return '<div class="row"><span>' + label + '</span><span>' + info + '</span>' +
      '<span class="acts">' + actions(r) + '</span></div>';
  }
  function listHtml(){
    let h = "";
    if (S.refused) h += '<div class="err">ENTRY REFUSED: ' + esc(S.refused) + '</div>';
    if (S.err) h += '<div class="err">' + esc(S.err) + '</div>';
    h += '<button class="row mine" data-x="maze"><span>MY MAZE</span><span>' +
      (S.owned ? "THE MAZE IS YOURS" : "conquer your own maze · you alone") + '</span></button>';
    h += '<button class="row mine" data-x="solo"><span>SOLO</span><span>classic, offline</span></button>';
    const mine = S.mine && S.data.find((r) => r.code === S.mine);
    if (!S.mine)
      h += '<button class="row mine" data-x="create"><span>MY ROOM — open a private maze</span>' +
        '<span>you play at once · others can join</span></button>';
    else if (!mine || mine.join === false)
      h += '<button class="row mine" data-x="create"><span>MY ROOM — finished</span>' +
        '<span>press to open a new one</span></button>';
    else h += roomRow(mine, "MY ROOM · " + esc(mine.code));
    for (const r of S.data){
      if (r.code === S.mine) continue;
      h += roomRow(r, esc(r.name || r.code) + (r.hid ? " · #" + esc(r.hid) : ""));
    }
    return h;
  }
  function draw(){
    root.innerHTML = '<div class="panel">' +
      '<h2>ROOMS · YOU: ' + esc(shell.myId()) + (shell.myNick() ? " · " + esc(shell.myNick()) : "") + '</h2>' +
      '<div class="nickrow"><input id="lobbyNick" maxlength="20" placeholder="display name — maps to ID ' +
      esc(shell.myId()) + ' (optional)" value="' + esc(shell.myNick()) + '"></div>' +
      '<div class="list" id="roomList">' + listHtml() + '</div>' +
      '<div class="bar"><button data-x="refresh">REFRESH</button>' +
      '<button class="alt" data-x="close">CLOSE MENU</button></div></div>';
  }
  function drawList(){
    const el = root.querySelector(".list");
    if (el) el.innerHTML = listHtml();
  }
  async function refresh(){
    if (!S.open) return;
    const l = await shell.fetchRooms(fetchFn);
    if (!S.open) return;
    S.err = l ? "" : "no rooms from the relay — is the server up?";
    if (l) S.data = l;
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
      if (code){ close(); onPick({ kind: x, code }); }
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
    setRefused(why){ S.refused = why || ""; if (S.open) drawList(); },
    setOwned(v){ S.owned = !!v; if (S.open) drawList(); },
    dispose(){ close(); root.removeEventListener("click", click); root.removeEventListener("input", input); },
  };
}

export { createLobby, rowActions };
