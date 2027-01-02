// app/wait/strip-light.js — the light on the poster's line as the game's canvas draws it: how bright it is
// now. The same flash as index.html's wait-flash, so the poster blinks alike on every screen (owner
// 2027-01-02). calm (who asked for less motion): still, and lit.
const soft = (x) => x * x * (3 - 2 * x);

/**
 * @param {{img:HTMLImageElement|null, flash:{ms:number, peak:number, dark:number}, now:() => number, calm:boolean}} o
 *        flash: a round's length; the shares of it where the light is full and where it is out again
 * @returns {{img:HTMLImageElement|null, glow:() => number}} glow: 0 (out) .. 1 (full)
 */
export function createStripLight({ img, flash: { ms, peak, dark }, now, calm }) {
  const glow = () => {
    const at = (now() % ms) / ms;
    return at < peak ? soft(at / peak) : at < dark ? soft((dark - at) / (dark - peak)) : 0;
  };
  return { img, glow: calm ? () => 1 : glow };
}
