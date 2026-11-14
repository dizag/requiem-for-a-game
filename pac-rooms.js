"use strict";
/* pac-rooms.js — ROOMS & MENU: reads /rooms from the relay and draws the
   ONE menu there is: the room list. (10 Nov 2026, Adit:) the mode-select
   screen and the solo game are GONE — a page that opens goes straight to
   the list; a page with ?room= goes straight into that room. There is no
   seat picker either: entering a room takes the FIRST free seat (the relay
   decides; a room with no free seat can only be watched). Identity is
   automatic: every tab carries an ID from its CID; the name field only
   MAPS a display name to that ID — memory only, zero disk.
   The transport lives in pac-net.js; this file only answers WHICH room and
   HOW (join/watch). A room the client knows to be a husk (join===false)
   gets no button. */
function lEsc(s){ return String(s).replace(/[<>&"]/g, "·"); }

function fetchRooms(done){
  if (typeof fetch !== "function") { done(null); return; }
  fetch("/rooms", { cache: "no-store" })           // NEVER cache the list:
    .then(r => r.ok ? r.json() : [])                // a stale room must not
    .then(l => done(Array.isArray(l) ? l : null, null)) // look joinable
    .catch(e => done(null, e));
}

/* IDENTITY: a short human label cut from the per-tab CID. The FULL CID is
   what the room protocol carries (hello/join/resume); the label only makes
   two players with the same typed name distinguishable. Reload = new ID by
   design (the no-disk rule is Adit's, and a disk nickname would recreate
   the one-nick-two-rooms fight he just banned). */
function myId(){
  const s = String(typeof CID !== "undefined" ? CID : "0")
    .replace(/[^0-9a-f]/gi, "").slice(0, 6).toUpperCase();
  return s || "GUEST";
}

/* A room code that is mine: name (or "GUEST") + my ID, so two tabs typing
   the same name never fight over one map. The "@4" tail = seats per map;
   the relay starts the game at 2+ players. */
function createCode(){
  let base = (myNick() || "GUEST").toUpperCase().replace(/[^0-9A-Z_-]/g, "");
  if (!base) base = "GUEST";
  base = base.slice(0, 9) + "-" + myId().slice(0, 4);
  let code = base, k = 2;
  while (MENU.data.some(r => r.code === code || r.code === code + "@4"))
    code = base + "-" + (k++);
  return code + "@4";
}

/* MY MAZE (conquest, phase A): the tab's private one-seat maze, built from
   its home seed. The room code is a hash (fnv1a) of the WHOLE CID, so it
   is stable for the tab's life, does not clash with "NAME-XXXX" classic
   codes, and stays spread out on plain-http LAN too, where the CID is a
   timestamp + random string, not a UUID. A reload = new CID = new home
   maze (spec §3.6, nothing on disk). */
function conquestCode(){
  const cid = String(typeof CID !== "undefined" ? CID : "");
  return "MAZE-" + CORE.fnv1a(cid).toString(16).padStart(8, "0").toUpperCase();
}
/* ?cool=<n> (positive integer ticks) shortens the failed-attempt wait; the
   relay validates it and it travels with the room to every createWorld. */
const CQ_COOL = (() => {
  try {
    const v = new URLSearchParams(location.search).get("cool");
    return /^[1-9][0-9]{0,6}$/.test(v || "") ? +v : 0;
  } catch (e){ return 0; }
})();
function conquestRow(){
  const v = (conquestLobby().inMyRoom && typeof world !== "undefined")
    ? conquestView(world) : null;
  return '<button class="row mine" data-x="conquest">' +
    '<span>MY MAZE</span><span>' +
    (v && v.won ? 'THE MAZE IS YOURS'
                : 'conquer your own maze · you alone') +
    '</span></button>';
}
/* Leave the old socket for good before a new create: never a second create
   on a live socket. onclose of a NET marked dead does nothing (no resume),
   and the relay must have seen the close before the create on the same
   code arrives, or it answers CODE TAKEN — hence the wait for onclose. */
function netDrop(then){
  const old = NET;
  if (!old || !old.ws || old.ws.readyState > 1){ then(); return; }
  old.dead = true;
  let done = false;
  const go = () => { if (done) return; done = true; then(); };
  old.ws.addEventListener("close", go);
  setTimeout(go, 1500);
  try { old.ws.close(); } catch (e){ go(); }
}
function startConquest(){
  const code = conquestCode();
  if (NET && !NET.dead && conquestLobby().inMyRoom){ closeMenu(); return; }
  closeMenu();
  netDrop(() => {
    NET = null; HERO = 0; DEATH_AT = 0; DEATH_TXT = null;
    try {                                   // the link names the maze
      const q = new URLSearchParams(location.search);
      q.set("room", code); q.delete("seat");
      history.replaceState(null, "", location.pathname + "?" + q.toString());
    } catch (e){}
    netStart(code, null, { create: true, conquest: true,
                           ...(CQ_COOL ? { coolTicks: CQ_COOL } : {}) });
  });
}

/* MENU stays open until a game starts; the list refreshes every 2 s while
   it is open. MY.code = the room this tab opened (memory only). */
const MENU = { open: false, timer: 0, data: [], err: "" };
const MY = { code: "" };

function roomState(r){ return r.state === "тече" ? "live" : "waiting"; }

function myRow(){
  if (!MY.code)
    return '<button class="row mine" data-x="create">' +
      '<span>MY ROOM — open a private maze</span>' +
      '<span>you play at once · others can join</span></button>';
  const r = MENU.data.find(x => x.code === MY.code);
  if (!r || r.join === false)
    return '<button class="row mine" data-x="create">' +
      '<span>MY ROOM — finished</span>' +
      '<span>press to open a new one</span></button>';
  const play = r.state !== "тече" ? r.players < r.N
             : (r.holes && r.holes.length) > 0 || r.players < r.N;
  return '<button class="row mine" data-x="' + (play ? "join" : "watch") +
    '" data-code="' + lEsc(r.code) + '">' +
    '<span>MY ROOM · ' + lEsc(r.code) + '</span><span>' +
    r.players + '/' + r.N + ' · ' + roomState(r) +
    (play ? ' · press to take a seat' : ' · press to watch') +
    '</span></button>';
}
function roomRows(){
  /* One action per row (Adit: no seat choosing). JOIN means "take the
     FIRST free seat" — the relay decides which one that is; a room with no
     free seat offers WATCH only (a plain join there answers 'full'). */
  return MENU.data.filter(r => r.code !== MY.code).map(r => {
    const name = lEsc(r.name || r.code) +
      (r.hid ? " · #" + lEsc(r.hid) : "");
    const info = r.players + '/' + r.N + ' · ' + roomState(r);
    if (r.join === false)
      return '<div class="row dead"><span>' + name + '</span><span>' +
        info + ' · stalled — no entry</span></div>';
    const play = r.state !== "тече" ? r.players < r.N
               : (r.holes && r.holes.length) > 0;
    if (!play)
      return '<button class="row" data-x="watch" data-code="' +
        lEsc(r.code) + '">' + '<span>' + name + '</span><span>' + info +
        ' · full — press to watch</span></button>';
    if (r.state === "тече")
      return '<div class="row"><button data-x="join" data-code="' +
        lEsc(r.code) + '">' + name + ' · ' + info +
        ' · press to take a seat</button>' +
        '<button class="alt" data-x="watch" data-code="' + lEsc(r.code) +
        '">WATCH</button></div>';
    return '<button class="row" data-x="join" data-code="' + lEsc(r.code) +
      '">' + '<span>' + name + '</span><span>' + info +
      ' · press to take a seat</span></button>';
  }).join("");
}
function roomListHtml(){
  let err = MENU.err ? '<div class="err">' + lEsc(MENU.err) + '</div>' : "";
  const why = conquestLobby().refused;     // e.g. PRIVATE MAZE
  if (why) err = '<div class="err">ENTRY REFUSED: ' + lEsc(why) + '</div>' + err;
  const list = conquestRow() + myRow() + roomRows();
  return err + (list ||
    '<div class="err">no rooms from the relay — press REFRESH</div>');
}
function identityRow(){
  /* The name input sits ABOVE the list and is NOT repainted by the 2 s
     refresh (only #roomList is) — the caret stays put. It maps a display
     name onto my auto ID; leaving it empty plays me under the ID itself. */
  return '<div class="nickrow"><input id="menuNick" maxlength="20" ' +
    'placeholder="display name — maps to ID ' + lEsc(myId()) +
    ' (optional)" value="' + lEsc(myNick()) + '"></div>';
}
function menuHtml(){
  return '<h2>ROOMS · YOU: ' + lEsc(myId()) +
    (myNick() ? ' · ' + lEsc(myNick()) : '') + '</h2>' +
    identityRow() +
    '<div id="roomList">' + roomListHtml() + '</div>' +
    '<div class="bar"><button data-x="refresh">REFRESH</button>' +
    '<button class="alt" data-x="close">CLOSE MENU</button></div>';
}
function drawMenu(){
  /* The HTML ships #menu as an empty div — the WHOLE menu lives in it,
     repainted on open; the 2 s refresh then only swaps #roomList. */
  const m = document.getElementById("menu");
  if (!m) return;
  m.innerHTML = menuHtml();
  // NOTE: the click listener lives in pac-keys.js (menuBox
  // listener) — attaching it here too made EVERY click fire
  // menuClick TWICE: join + immediate 'NET exists' reload.
}
function drawRoomList(){
  if (!MENU.open) { clearInterval(MENU.timer); MENU.timer = 0; return; }
  const el = document.getElementById("roomList");
  if (el) el.innerHTML = roomListHtml();
}
function refreshRooms(){
  if (!MENU.open || NET) { clearInterval(MENU.timer); MENU.timer = 0; return; }
  fetchRooms((list, err) => {
    if (!MENU.open) return;
    MENU.err = list ? "" : "no rooms from the relay — is the server up?";
    if (list) MENU.data = list;
    drawRoomList();
  });
}
function openMenu(){
  const m = document.getElementById("menu");
  if (!m) return;
  MENU.open = true;
  m.classList.add("show");
  drawMenu();
  clearInterval(MENU.timer);
  MENU.timer = setInterval(refreshRooms, 2000);
  refreshRooms();
}
function closeMenu(){
  MENU.open = false;
  clearInterval(MENU.timer); MENU.timer = 0;
  const m = document.getElementById("menu");
  if (m) m.classList.remove("show");
}
function menuJoin(code, opts){
  if (NET){ location.reload(); return; }   // an old socket = a broken one
  closeMenu();
  netStart(code, null, opts);
}
function menuClick(e){
  const b = e.target && e.target.closest ? e.target.closest("[data-x]") : null;
  if (!b) return;
  e.preventDefault();
  const x = b.getAttribute("data-x");
  if (x === "refresh") refreshRooms();
  else if (x === "close") closeMenu();
  else if (x === "conquest") startConquest();
  else if (x === "create"){
    const code = createCode();
    MY.code = code.split("@")[0];
    menuJoin(code, { create: true });
  }
  else if (x === "join" || x === "watch"){
    const code = b.getAttribute("data-code");
    if (!code) return;
    menuJoin(code, x === "watch" ? { watch: true } : {});
  }
}
function openEndMenu(){
  /* End of a round (or a dead NET): the player lands back on the LIST.
     A live NET must not be re-entered through a stale list — that path
     reloads the page instead (menuJoin). */
  // Conquest win = the end of the round as for a classic win: the list
  // opens although the private room's socket stays alive (it is owned now).
  const cqv = typeof world !== "undefined" ? conquestView(world) : null;
  const cqWon = !!cqv && cqv.state === "win";
  if (NET && !NET.dead && !cqWon) return;
  if (!MENU.open) openMenu();
}
if (typeof window !== "undefined"){
  window.__PAC_HOOKS = { drawRoomList, refreshRooms, openMenu, closeMenu };
}
