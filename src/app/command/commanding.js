// src/app/command/commanding.js — owner 2026-12-08: the COMMAND panel says
// which maze it commands ("Commanding: maze N"). N is the maze's number on
// the world map (mazeNo), found by its code among the last map message's
// squares; null when the panel shows no maze or the map has no such square.
import { mazeNo } from "../worldmap/number.js";

const squaresOf = (msg) => (msg && Array.isArray(msg.squares) ? msg.squares : []);

export function commandingNo(code, mapMsg){
  if (typeof code !== "string" || code === "") return null;
  const sq = squaresOf(mapMsg).find((s) => s && s.code === code);
  return sq ? mazeNo(sq) : null;
}
