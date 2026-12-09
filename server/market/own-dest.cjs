// own-dest.cjs — Market part 2 final review fix 4: is a package's
// destination a maze the player owns now? The same source as MarketView's
// targets and Courier's destOk: the grid's square at dest and its owner
// (MapKnowledge.ownerOf, the maze record). A buy or a take of such a package
// is refused (refused.missionOwnDest); the market rows carry it as toMe.
"use strict";

// ownsDest({homes, knowledge}, pid, dest) -> true when dest's square is pid's maze
function ownsDest({ homes, knowledge }, pid, dest) {
  const sq = dest ? homes.grid.at(dest.x, dest.y) : null;
  return !!sq && knowledge.ownerOf(sq) === pid;
}

module.exports = { ownsDest };
