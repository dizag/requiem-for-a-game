// render-canvas2d/banner-text.js — what the centre banner says this frame, and in which colour
// role: shared by the 2D canvas and the 3D city (both draw it with overlays.js drawBanner).
// bannerOf(v, down, t) -> {txt, sub, tone} — txt "" means no banner; tone: "win" | "lose" | "text"
// (the theme's T.hud[tone]). down: my hero is down (down.js heroDown); t: the text port.
export function bannerOf(v, down, t){
  const net = v.net;
  const msg = v.msg ? t(v.msg, v.msgArgs) : "";
  let txt = v.state === "ready" ? (net && net.dead ? msg : t("start.prompt")) : msg;
  // a watcher has no seat: hero is the view's fallback, never "my" death
  if (down && !(net && net.watch)) txt = v.deathText || t("death.banner");
  let sub = v.state !== "ready" ? t("banner.newGame") : "";
  const cq = v.conquest;
  if (cq){
    if (v.state === "cool"){ txt = t("attempt.retryIn", { s: cq.secsLeft }); sub = ""; }
    else if (v.state === "win" && cq.conquered){
      txt = t("conquest.won");          // mine: a moment only, the loop owns it (loop-win.js)
      sub = t(cq.ownerSeat === v.me ? "banner.command" : "banner.menu");
    } else if (v.state === "ready" && cq.attempt > 1){
      txt = t("attempt.n", { n: cq.attempt }); sub = t("start.prompt");
    }
  }
  const tone = v.state === "win" ? "win" : (down || v.state === "over" || v.state === "cool") ? "lose" : "text";
  return { txt, sub, tone };
}

// the shared maze has not started and this tab plays in it: the WAITING screen instead of the maze
export const waitingOf = (v) => {
  const net = v.net;
  return v.state === "ready" && !!(net && !net.dead && !net.watch && !net.lobby);
};
