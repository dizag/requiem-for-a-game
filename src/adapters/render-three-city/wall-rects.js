// render-three-city/wall-rects.js — splits the maze's wall cells into rectangles: each rectangle
// is one city block (or, when it is one cell thin, a fence). Pure: no Three.js, no drawing.

/**
 * Greedy cover, row by row: the first free wall cell starts a rectangle that grows right as far
 * as it can, then down while the whole row below is free wall too.
 * @returns {{x:number, y:number, w:number, h:number}[]} in cells
 */
export function wallRects(maze, cols, rows) {
  const used = new Uint8Array(cols * rows), wall = (x, y) => maze[y * cols + x] === 1 && !used[y * cols + x];
  const out = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    if (!wall(x, y)) continue;
    let w = 1; while (x + w < cols && wall(x + w, y)) w++;
    let h = 1; while (y + h < rows && rowFree(wall, x, y + h, w)) h++;
    for (let j = y; j < y + h; j++) used.fill(1, j * cols + x, j * cols + x + w);
    out.push({ x, y, w, h });
  }
  return out;
}

const rowFree = (wall, x, y, w) => { for (let i = 0; i < w; i++) if (!wall(x + i, y)) return false; return true; };

/** A rectangle one cell thin is a fence (a low quay), not a block. */
export const isFence = (r) => Math.min(r.w, r.h) < 2;

/** A block that touches the map's edge is the frame around the maze: a park, no houses. */
export const onEdge = (r, cols, rows) => r.x === 0 || r.y === 0 || r.x + r.w === cols || r.y + r.h === rows;

/** What a wall rectangle becomes in the city: "fence", "park" or "block" (houses). */
export const kindOf = (r, cols, rows) => (isFence(r) ? "fence" : onEdge(r, cols, rows) ? "park" : "block");

/** The rectangle in metres: cell centres sit at cell × cellM, so a cell spans ±cellM/2. */
export function rectInMetres(r, cellM) {
  return { minX: (r.x - 0.5) * cellM, maxX: (r.x + r.w - 0.5) * cellM, minZ: (r.y - 0.5) * cellM, maxZ: (r.y + r.h - 0.5) * cellM };
}
