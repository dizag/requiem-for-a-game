// render-canvas2d/ring-tag.js — a player's three characters inside the ring
// under its ship (owner 2027-01-02: in the middle, small, no rims; they
// replace the signs over the ships). Shared by the 2D view and the city's ring
// sheet (hero-rings.js); each gives its own look: font, fill, y (how far under
// the ring's middle, so the ship does not hide them), tall (times as high as
// wide: the city sees its ground at a slant).
const DRAW = {
  true: (ctx, look, tag) => {
    ctx.save(); ctx.translate(0, look.y); ctx.scale(1, look.tall);
    ctx.font = look.font; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = look.fill; ctx.fillText(tag, 0, 0);
    ctx.restore();
  },
  false: () => undefined,
};

/** Draws tag (a string, or null: nothing) in the ring whose middle is the context's 0,0. */
export const drawRingTag = (ctx, look, tag) => DRAW[typeof tag === "string"](ctx, look, tag);
