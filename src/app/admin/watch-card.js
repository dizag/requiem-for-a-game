// src/app/admin/watch-card.js — admin world map Task 3: the square card
// beside the watched maze, as glue between the watch and the card's view.
// No DOM of its own.
//   o.card: {square(rows, note), maze(rows), live(rows), clear()} — the
//     card's view (card-view.js); note = a text key ("" = none);
//   o.factsOf(layout): the map's facts (maps.js mapFacts of its cardWorld);
//     one that throws or gives null leaves only the ghosts row.
// open(code, layout, mapMsg): a watch starts — the square (by its code in
// the last admin map) and the maze; map(mapMsg): a new admin map refreshes
// the square; live(v, names, state): the watched world now; close(): the
// watch ended. After close nothing is shown until the next open.
import { squareOf, squareRows, mazeRows, liveRows } from "./square-card.js";

// a square -> its rows; none -> no rows and the note that the room has no square
const SQUARE = {
  true: (sq) => [squareRows(sq), ""],
  false: () => [[], "admin.card.noSquare"],
};

function createWatchCard({ card, factsOf }){
  let code = null;
  const facts = (layout) => { try { return factsOf(layout) || null; } catch (e){ return null; } };
  const showSquare = (msg) => {
    const sq = squareOf(msg, code);
    card.square(...SQUARE[!!sq](sq));
    return sq;
  };
  const ON = { true: (f) => f(), false: () => undefined };
  const whileOpen = (f) => ON[code !== null](f);
  return {
    open(c, layout, msg){
      code = String(c);
      const sq = showSquare(msg);
      card.maze(mazeRows(facts(layout), sq ? sq.ghosts : null));
    },
    map(msg){ whileOpen(() => showSquare(msg)); },
    live(v, names, state){ whileOpen(() => card.live(liveRows(v, names, state))); },
    close(){ code = null; card.clear(); },
  };
}

export { createWatchCard };
