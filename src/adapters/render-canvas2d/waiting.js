// render-canvas2d/waiting.js — the screen while the shared maze has not started: the poster, and its
// words over a dark foot (owner 2027-01-01: no black screen behind a text). Shared by the 2D canvas and
// the 3D city's top layer (hud-layer.js).
//   drawWaiting(ctx, T, t, W, H, poster)  W, H: UI units (ui-scale.js); t: the text port; poster: the
//   page's own picture (RenderOpts.poster) or null: until it has come, the plain dark screen.
import { font } from "./draw.js";

// the picture scaled by k, at the top; its spare or cut width shared out by focusX
const boxAt = (k, pw, ph, W, focusX) => [(W - pw * k) * focusX, 0, pw * k, ph * k];

/** Where the picture goes, [x, y, w, h] each. fill: no gaps (cut at the sides, more of the left one: the
 *  faces are right of the middle, as in index.html's .poster-art); whole: all of it, in the middle. */
export const posterFill = (pw, ph, W, H, focusX) => boxAt(Math.max(W / pw, H / ph), pw, ph, W, focusX);
export const posterWhole = (pw, ph, W, H) => boxAt(Math.min(W / pw, H / ph), pw, ph, W, 0.5);

const hasCome = (img) => !!(img && img.complete && img.naturalWidth);

function drawPoster(ctx, P, W, H, img){
  const size = [img.naturalWidth, img.naturalHeight, W, H], wide = W > H;
  ctx.globalAlpha = wide ? P.behind : 1;     // a wide surface: a dim one fills it, the whole one stands on it
  ctx.drawImage(img, ...posterFill(...size, P.focusX));
  ctx.globalAlpha = 1;
  if (wide) ctx.drawImage(img, ...posterWhole(...size));
  const foot = ctx.createLinearGradient(0, H * P.footFrom, 0, H);
  foot.addColorStop(0, P.footIn); foot.addColorStop(P.footFull, P.footOut); foot.addColorStop(1, P.footOut);
  ctx.fillStyle = foot; ctx.fillRect(0, H * P.footFrom, W, H * (1 - P.footFrom));
}

export function drawWaiting(ctx, T, t, W, H, poster = null){
  const F = T.hud.font, P = T.bg.poster, on = hasCome(poster), y = on ? H * P.textAt : H / 2;
  ctx.fillStyle = T.bg.waiting;
  ctx.fillRect(0, 0, W, H);
  if (on) drawPoster(ctx, P, W, H, poster);
  ctx.fillStyle = T.hud.text;
  ctx.font = font(19, true, F);
  ctx.textAlign = "center";
  ctx.fillText(t("wait.start"), W / 2, y);
  ctx.font = font(14, false, F);
  ctx.fillStyle = T.hud.sub;
  ctx.fillText(t("wait.startNow"), W / 2, y + 30);
  ctx.textAlign = "left";
}
