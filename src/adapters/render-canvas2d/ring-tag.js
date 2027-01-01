// render-canvas2d/ring-tag.js — a player's three characters on the ring under
// its ship (owner 2027-01-01: "below, on the little circle"; they replace the
// signs over the ships): along the ring's lower side, each upright (tilted, a 1
// could not be read), their rim breaking its line. Shared by the 2D view and the
// city's ring sheet (hero-rings.js); each gives its own look: font, fill, rim
// (colours), edge (the rim's width), stepDeg (degrees of the ring from letter to
// letter), tall (times as high as wide: the city sees its ground at a slant).
const RAD = Math.PI / 180;

/** Draws tag (a string, or null: nothing) on the ring of radius r round the context's 0,0. */
export function drawRingTag(ctx, look, tag, r) {
  const letters = [...(tag ?? "")], mid = (letters.length - 1) / 2;
  ctx.font = look.font; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
  const each = (draw) => letters.forEach((c, i) => {
    const a = (i - mid) * look.stepDeg * RAD;
    ctx.save(); ctx.translate(Math.sin(a) * r, Math.cos(a) * r); ctx.scale(1, look.tall); draw(c); ctx.restore();
  });
  ctx.strokeStyle = look.rim; ctx.lineWidth = look.edge; each((c) => ctx.strokeText(c, 0, 0));   // all rims first: none over a letter
  ctx.fillStyle = look.fill; each((c) => ctx.fillText(c, 0, 0));
}
