"use strict";
/* pac-keys.js — ЧОВЕШКИЯТ входен слой: бутони, клавиатура, кликове по
   модала. Зарежда СЛЕД pac-rooms.js: menuClick се подава като референца
   още при зареждането. Логиката зад бутоните е в pac-io.js. */
if (typeof document !== "undefined" && document.addEventListener){
  const bL = document.getElementById("bL"), bR = document.getElementById("bR");
  const go = fn => e => { e.preventDefault(); fn(); };
  /* Готовност с жива мрежа: бутоните, копчетата и Интервал дават старт
     веднага (netStartNow в pac-net.js), а не празното досега отваряне на
     менюто. Соловият път не се променя — там няма NET и старото си остава. */
  const jump = () => {
    if (world.state === "ready" && NET && !NET.dead && !NET.watch &&
        !NET.ls && NET.ws && NET.ws.readyState === 1){
      netStartNow(); return true;
    }
    return false;
  };
  if (bL) bL.addEventListener("pointerdown", go(() => { if (!jump()) tapTurn(-1); }));
  if (bR) bR.addEventListener("pointerdown", go(() => { if (!jump()) tapTurn(+1); }));
  const cvEl = document.getElementById("cv");
  if (cvEl) cvEl.addEventListener("pointerdown", go(() => { if (world.state !== "play" && !jump()) openEndMenu(); }));
  document.addEventListener("keydown", e => {
    // Клавишите за управление са НЕактивни: (а) когато фокусът е в текстово
    // поле (НИК/код се пишат на мира), (б) докато модалът е отворен —
    // управлението се активира чак СЛЕД избора на какво ще се играе.
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" ||
              t.isContentEditable)) return;
    if (MENU.open) return;
    const k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a"){ tapTurn(-1); e.preventDefault(); }
    else if (k === "arrowright" || k === "d"){ tapTurn(+1); e.preventDefault(); }
    else if (k === " " || k === "enter" || k === "r"){
      if (!jump()) openEndMenu();
      e.preventDefault();
    }
  });
  /* Мрежата: единственият изход насред игра е бутонът под копчетата. */
  const bSolo = document.getElementById("bSolo");
  const menuBox = document.getElementById("menu");
  if (menuBox){
    menuBox.addEventListener("click", menuClick);
    // НИКЪТ: памет само (NICK), нулев диск. Полетата го четат през myNick().
    menuBox.addEventListener("input", e => {
      if (e.target && e.target.id === "menuNick")
        NICK = String(e.target.value || "").slice(0, 20);
    });
  }
  if (bSolo) bSolo.addEventListener("pointerdown", e => {
    e.preventDefault();
    if (!NET) return;
    if (NET.ws && NET.ws.readyState === 1 && !NET.dead) {
      try { NET.ws.send(JSON.stringify({ t: "leave" })); } catch (e2) {}
    }
    // СОЛО = изход от мрежата. Ако ?room/?seat останат в линка, reload
    // веднага вкарва отново в стаята (или в отказ) — бутора става примка.
    // Махаме само тях; ?maze/?dots си остават (общ.map = общ линк!).
    let href = null;
    try {
      if (location.search){
        const q = new URLSearchParams(location.search);
        q.delete("room"); q.delete("seat");
        const s = q.toString();
        href = location.pathname + (s ? "?" + s : "");
      }
    } catch (e2){ href = null; }
    if (href !== null && location.replace) location.replace(href);
    else location.reload();
  });
}
