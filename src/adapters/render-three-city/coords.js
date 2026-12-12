// render-three-city/coords.js — maze cells to scene metres. Cell centres sit at cell * cellM;
// north (direction 0) is -z, east +x.
export const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]];      // view direction 0 N, 1 E, 2 S, 3 W -> [dx, dz]

export const toWorld = (cellM, x, y) => [x * cellM, y * cellM];

/** The yaw that turns a model whose bow points to +x toward direction h, plus a per-model offset. */
export const yawOf = (h, offsetRad = 0) => {
  const [dx, dz] = DIRS[((h % 4) + 4) % 4];
  return -Math.atan2(dz, dx) + offsetRad;
};

/** The same for any way (dx east, dz south — cells or metres), not only the 4 directions. */
export const yawOfWay = (dx, dz, offsetRad = 0) => -Math.atan2(dz, dx) + offsetRad;
