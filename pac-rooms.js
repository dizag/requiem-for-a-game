"use strict";
/* pac-rooms.js — СТАИТЕ И МЕНЮТО: четене на /rooms от релето, генериране
   на код за нова стая и модалът MENU v2 (избор СОЛО / МРЕЖА / списък със
   стаи). Транспортът е в pac-net.js; тук само се решава КОЯ стая и как. */

/* ЛОБИ v1 е ИЗТРИТ (2026-11-08): отдавна не се рисуваше — openLobby нямаше
   нито един вик, а единственият път, който вдигаше display на кутията,
   минаваше през него. Живият избор на стая е модалът MENU v2 отдолу; ръчният
   код влиза само през ?room= линк или __PAC.net.open за e2e-тата. Наследници
   от стария куп: lEsc, fetchRooms (живи — refreshRooms ги вика) и createCode
   (жив — menuClick); списъкът за дедупа на кода вече е MENU.data. */
function lEsc(s){ return String(s).replace(/[<>&"]/g, "·"); }

function fetchRooms(done){
  if (typeof fetch !== "function") { done(null); return; }
  fetch("/rooms", { cache: "no-store" })
    .then(r => r.ok ? r.json() : [])
    .then(l => done(Array.isArray(l) ? l : null, null))
    .catch(e => done(null, e));
}

function createCode(){
  let base = (myNick() || "ГОСТ").toUpperCase().replace(/[^0-9A-ZА-Я_-]/g, "");
  if (!base) base = "ГОСТ";
  base = base.slice(0, 10) + "МАЗЕ";
  let code = base, k = 2;
  while (MENU.data.some(r => r.code === code || r.code === code + "@4")) code = base + "-" + (k++);
  return code + "@4";
}

/* ==================== MENU v2 (модал, без скрол по телефона) ===========
   Отваря се на зареждане и когато те убият/излезеш. position:fixed OVER
   страницата — бутоните са под палеца без скролване; списъкът със стаи
   скроли САМО вътре в панела. НИКЪТ се записва сам при всяка клавиша и
   полето е ИЗВЪН презарежданата lista: старият долен панел си прерисува
   innerHTML-а на всеки 2 s и изтриваше наполовина написания ник.
   Режими: 'main' = СОЛО / МРЕЖА; 'rooms' = списък + СЪЗДАЙ (политва на
   2 s, докато няма включена игра). */
const MENU = { open: false, mode: "main", timer: 0, data: [], err: "" };

function menuNickRow(){
  return '<div class="nickrow"><input id="menuNick" maxlength="20" '
       + 'placeholder="НИК (запазва се сам)" value="' + lEsc(myNick()) + '"></div>';
}
function roomRows(){
  return MENU.data.map(r => {
    /* G2: течаща ГОРЕЩА стая изпраща списък „holes" — кой точно стол е
       свободен. Играчът си избира стол и кацва НАД него (чрез доказано
       работния път {t:"resume", seat}); без „holes" (старо реле, студен
       режим) работи старата логика долу. Номерът е протоколен (0-тен),
       същият като в ?seat=N. */
    /* Честен списък: стая на застой (релето би отказал влизането) не
       предлага нито стол, нито наблюдение — редът е само информационен. */
    if (r.join === false){
      return '<div class="row dead"><span>' + lEsc(r.name || r.code) +
        '</span><span>' + r.players + '/' + r.N +
        ' · на застой — входът отказва</span></div>';
    }
    if (r.state === "тече" && r.holes && r.holes.length){
      const chips = r.holes.map(s =>
        '<button data-x="seat" data-code="' + lEsc(r.code) +
        '" data-seat="' + s + '">ИГРАЙ · стол ' + s + '</button>').join("") +
        '<button class="alt" data-x="watch" data-code="' + lEsc(r.code) +
        '">САМО НАБЛЮДАВАЙ</button>';
      return '<div class="row"><span>' + lEsc(r.name || r.code) +
        '</span><span>' + r.players + '/' + r.N +
        ' · тече · избери стол</span></div>' +
        '<div class="bar">' + chips + '</div>';
    }
    const hasSeats = r.players < r.N;
    const joinable = hasSeats;
    const watch = !hasSeats;
    return '<button class="row' + (joinable || watch ? "" : " dead") + '"' +
      ((joinable ? ' data-x="join"' : watch ? ' data-x="watch"' : "") +
       (joinable || watch ? ' data-code="' + lEsc(r.code) + '"' : "")
       + '>') +
      '<span>' + lEsc(r.name || r.code) + '</span><span>' +
      r.players + '/' + r.N + ' · ' + lEsc(r.state) +
      (hasSeats && r.state === "тече" ? ' · влез' : (watch ? ' · наблюдавай' : '')) + '</span></button>';
  }).join("");
}
function roomListHtml(){
  return roomRows() || '<div class="err">' + lEsc(
    MENU.err || "няма чакащи стаи — СЪЗДАЙ нова или ОПРЕСНИ") + '</div>';
}
function menuHtml(title){
  if (MENU.mode === "rooms")
    return '<h2>МРЕЖА — ИЗБЕРИ СТАЯ</h2>' + menuNickRow() +
      '<div id="roomList">' + roomListHtml() + '</div>' +
      '<div class="bar"><button data-x="create">СЪЗДАЙ СТАЯ</button>' +
      '<button data-x="refresh">ОПРЕСНИ</button></div>' +
      '<div class="bar"><button class="alt" data-x="solo">СОЛО</button>' +
      '<button class="alt" data-x="back">НАЗАД</button></div>';
  return '<h2>' + lEsc(title || "ИЗБЕРИ РЕЖИМ") + '</h2>' + menuNickRow() +
    '<button class="big" data-x="solo">СОЛО ИГРА</button>' +
    '<button class="big" data-x="create">МРЕЖА: НОВ МАЗЕ — ИГРАЯ ВЕДНАГА</button>' +
    '<button class="big alt" data-x="rooms">МРЕЖА: ЧУЖД МАЗЕ (на живо)</button>';
}
function drawMenu(title){
  const box = el("menu"); if (!box) return;
  box.innerHTML = '<div class="panel">' + menuHtml(title) + '</div>';
  box.className = "show";
  MENU.open = true;
}
function drawRoomList(){                       // САМО списъкът: никулът и
  const box = el("menu");                      // фокусът по input-а остават
  if (!box || !MENU.open || MENU.mode !== "rooms") return;
  const list = box.querySelector("#roomList");
  if (!list) { drawMenu(); return; }
  list.innerHTML = roomListHtml();
}
function stopMenuTimer(){ if (MENU.timer){ clearInterval(MENU.timer); MENU.timer = 0; } }
function refreshRooms(){
  fetchRooms((list, err) => {
    if (!MENU.open || MENU.mode !== "rooms") return;
    if (list) MENU.data = list;
    MENU.err = err ? "няма връзка със списъка: " + err.message
                   : (list ? "" : "няма връзка със списъка");
    drawRoomList();
  });
}
function openMenu(mode, title){
  if (typeof document === "undefined" || !el("menu")) return;
  MENU.open = true; MENU.mode = mode || "main"; MENU.data = []; MENU.err = "";
  drawMenu(title);
  stopMenuTimer();
  if (MENU.mode === "rooms"){
    refreshRooms();
    MENU.timer = setInterval(() => {
      if (!MENU.open || MENU.mode !== "rooms" || NET) stopMenuTimer();
      else refreshRooms();
    }, 2000);
  }
}
function closeMenu(){
  MENU.open = false; stopMenuTimer();
  const box = el("menu"); if (box) box.className = "";
}
function menuJoin(code, opts){
  if (NET){ location.reload(); return; }  // стар/мъртъв сокет = чист реейл
  closeMenu();
  netStart(code, null, opts);
}
function menuClick(e){
  const b = (e.target && e.target.closest) ? e.target.closest("[data-x]") : null;
  if (!b) return;
  const x = b.getAttribute("data-x");
  if (x === "solo"){
    if (NET) location.reload();            // мрежа (жива или мъртва) = реейл
    else { closeMenu(); startGame(); }
  }
  else if (x === "rooms") openMenu("rooms");
  else if (x === "back") openMenu("main");
  else if (x === "refresh") refreshRooms();
  else if (x === "join")
    menuJoin(b.getAttribute("data-code"));
  else if (x === "watch")
    menuJoin(b.getAttribute("data-code"), { watch: true });
  else if (x === "seat")
    menuJoin(b.getAttribute("data-code"),
             { resumeSeat: +b.getAttribute("data-seat") });
  else if (x === "create") menuJoin(createCode(), { create: true });
}
/* Край на игра (убиха ме / излязох) или зареждане: модалът, не авто-старт.
   Жива мрежова игра = без модал (там решенията са на релето). Мъртъв NET =
   списък със стаи; соло = избор СОЛО/МРЕЖА. */
function openEndMenu(){
  if (NET && !NET.dead) return;
  if (!MENU.open) openMenu(NET ? "rooms" : "main");
}