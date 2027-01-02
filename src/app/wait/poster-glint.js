// app/wait/poster-glint.js — the glint on the poster's line as the game's canvas draws it: which one, and where.
// The same run as index.html's poster-glint, so the poster looks alike on every screen (owner 2027-01-02:
// slow, as from passing headlights, not a flash; then the red and blue of a police car). The pictures take
// turns, one a round. calm (who asked for less motion): the first, still, in the middle.

/**
 * @param {{imgs:HTMLImageElement[], run:{ms:number, pass:number, from:[number, number]}, now:() => number, calm:boolean}} o
 *        run: src/config/poster.js POSTER_GLINT
 * @returns {() => {img:HTMLImageElement|undefined, shift:[number, number]}} the glint now; shift: how far its
 *          picture is from its place, in shares of its width and height
 */
export function createPosterGlint({ imgs, run: { ms, pass, from: [x, y] }, now, calm }) {
  const running = () => {
    const t = now(), left = 1 - 2 * Math.min(1, (t % ms) / ms / pass);   // 1 at the start .. -1 at the other end
    return { img: imgs[Math.floor(t / ms) % imgs.length], shift: [x * left, y * left] };
  };
  return calm ? () => ({ img: imgs[0], shift: [0, 0] }) : running;
}
