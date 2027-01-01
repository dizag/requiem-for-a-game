// render-three-city/hero-pose.js — how a hero's boat stands this frame, as the 2D canvas shows it:
// where (a jump in flight carries it), how high and big, whether it lies down (my hero, down:
// heroDown) and how see-through it is (down: dim; shield: blinks every 64 ms). Pure: no Three.js.
import { heroDown } from "../render-canvas2d/down.js";

/**
 * @param {Object} v the hero's View  @param {Object} ctx { mine, simMs, ex, jump, jumpGrow, inside: it waits in a portal }
 * @param {Object} hero CITY_3D.hero
 * @returns {{x:number,y:number,grow:number,liftM:number,down:boolean,alpha:number,visible:boolean}}
 */
export function heroPose(v, ctx, hero) {
  const { mine, simMs, ex, jump, jumpGrow, inside = false } = ctx;
  const down = !!mine && heroDown(v, ex);
  const grow = jump ? jump.k : 1;
  return {
    x: jump ? jump.x : v.x, y: jump ? jump.y : v.y, grow, down,
    liftM: down ? hero.down.hoverM : hero.hoverM + (jump ? hero.jumpLiftM * (grow - 1) / jumpGrow : 0),
    alpha: down ? hero.down.alpha : v.shield ? hero.shieldAlpha[((simMs || 0) >> 6) & 1] : 1,
    visible: !inside && (down || (!!v.alive && !v.done)),
  };
}
